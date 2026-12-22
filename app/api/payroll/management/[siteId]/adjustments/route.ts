import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import {
  ensureSitePeriod,
  isValidMonthKey,
  resolveSitePeriodWindow,
  syncSitePayrollCalculations,
} from '@/lib/payroll-engine'

const addAdjustmentSchema = z.object({
  userId: z.string().min(1),
  monthKey: z.string().refine(isValidMonthKey, 'Invalid monthKey').optional(),
  category: z.enum(['bonus', 'overtime', 'deduction']),
  amount: z.number().positive(),
  reason: z.string().trim().min(1).max(300),
})

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ siteId: string }> },
) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!canManagePayroll(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { siteId } = await context.params
  const parsed = addAdjustmentSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 })
  }

  try {
    const bonus = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM sites WHERE id = ${siteId} FOR UPDATE`

      const [site, targetEmp] = await Promise.all([
        tx.site.findUnique({ where: { id: siteId }, select: { id: true, code: true, cutoffDay: true } }),
        tx.user.findUnique({ where: { id: parsed.data.userId }, select: { id: true, name: true, siteId: true, status: true } }),
      ])
      if (!site || !targetEmp || targetEmp.siteId !== siteId) {
        throw new Error('NOT_FOUND')
      }

      const window = await resolveSitePeriodWindow(site.id, site.cutoffDay, {
        monthKey: parsed.data.monthKey,
        db: tx,
      })
      const period = await ensureSitePeriod(site.id, window, tx)

      if (targetEmp.status !== 'ACTIVE') {
        const existingCalc = await tx.payrollCalculation.findUnique({
          where: { userId_payrollPeriodId: { userId: targetEmp.id, payrollPeriodId: period.id } },
          select: { id: true },
        })
        if (!existingCalc) {
          throw new Error('INACTIVE_EMPLOYEE')
        }
      }

      await tx.$executeRaw`SELECT id FROM payroll_periods WHERE id = ${period.id} FOR UPDATE`
      const claimed = await tx.payrollPeriod.updateMany({
        where: { id: period.id, lockedAt: null },
        data: { updatedAt: new Date() },
      })
      if (claimed.count === 0) throw new Error('LOCKED')

      const created = await tx.payrollBonus.create({
        data: {
          userId: targetEmp.id,
          payrollPeriodId: period.id,
          type: 'manual',
          amount: parsed.data.amount,
          reason: parsed.data.reason,
          status: 'approved',
          approvedBy: user.id,
          approvedAt: new Date(),
          notes: parsed.data.category,
        },
      })

      await tx.payrollAuditLog.create({
        data: {
          payrollPeriodId: period.id,
          siteId,
          userId: targetEmp.id,
          actorId: user.id,
          actorName: user.name,
          action: 'ADD_ADJUSTMENT',
          summary: `Menambah adjustment ${parsed.data.category} untuk ${targetEmp.name} sebesar Rp ${parsed.data.amount.toLocaleString('id-ID')} (${parsed.data.reason}).`,
        },
      })

      const existingCalc = await tx.payrollCalculation.findUnique({
        where: { userId_payrollPeriodId: { userId: targetEmp.id, payrollPeriodId: period.id } },
      })
      if (existingCalc && (existingCalc.source === 'edited' || existingCalc.source === 'excel')) {
        const cat = parsed.data.category
        const bonusDelta = cat === 'bonus' ? parsed.data.amount : 0
        const otDelta = cat === 'overtime' ? parsed.data.amount : 0
        const dedDelta = cat === 'deduction' ? parsed.data.amount : 0
        const newBonusAmount = Number(existingCalc.bonusAmount) + bonusDelta
        const newOvertimeEarnings = Number(existingCalc.overtimeEarnings) + otDelta
        const newTotalDeductions = Number(existingCalc.totalDeductions) + dedDelta
        const newGross =
          Number(existingCalc.baseSalary) +
          Number(existingCalc.positionAllowance) +
          Number(existingCalc.earningsAmount) +
          newOvertimeEarnings +
          newBonusAmount
        const newNet = Math.max(
          0,
          newGross - Number(existingCalc.alphaDeduction) - newTotalDeductions,
        )
        await tx.payrollCalculation.update({
          where: { id: existingCalc.id },
          data: {
            bonusAmount: newBonusAmount,
            overtimeEarnings: newOvertimeEarnings,
            totalDeductions: newTotalDeductions,
            grossSalary: newGross,
            netPay: newNet,
          },
        })
      }

      await syncSitePayrollCalculations({
        siteId,
        monthKey: window.monthKey,
        actorId: user.id,
        actorName: user.name,
        tx,
      })

      return created
    }, { timeout: 30000 })

    return NextResponse.json({ adjustment: bonus }, { status: 201 })
  } catch (err) {
    if (err instanceof Error && err.message === 'NOT_FOUND') {
      return NextResponse.json({ error: 'Employee or site not found' }, { status: 404 })
    }
    if (err instanceof Error && err.message === 'INACTIVE_EMPLOYEE') {
      return NextResponse.json(
        { error: 'Adjustment tidak dapat ditambahkan untuk karyawan non-aktif tanpa baris payroll pada periode ini.' },
        { status: 409 },
      )
    }
    if (err instanceof Error && (err.message === 'LOCKED' || err.message.includes('Finalized & Locked'))) {
      return NextResponse.json({ error: 'Periode sudah Finalized & Locked.' }, { status: 409 })
    }
    console.error('[v0] Failed to add adjustment:', err)
    return NextResponse.json({ error: 'Failed to add adjustment' }, { status: 500 })
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ siteId: string }> },
) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!canManagePayroll(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { siteId } = await context.params
  const id = req.nextUrl.searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 })

  try {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM sites WHERE id = ${siteId} FOR UPDATE`

      const bonus = await tx.payrollBonus.findUnique({
        where: { id },
        include: { payrollPeriod: { select: { id: true, siteId: true, lockedAt: true, month: true } } },
      })
      if (!bonus || bonus.payrollPeriod.siteId !== siteId) {
        throw new Error('NOT_FOUND')
      }
      if (bonus.payrollPeriod.lockedAt) {
        throw new Error('LOCKED')
      }

      const emp = await tx.user.findUnique({ where: { id: bonus.userId }, select: { name: true } })

      await tx.$executeRaw`SELECT id FROM payroll_periods WHERE id = ${bonus.payrollPeriodId} FOR UPDATE`
      const claimed = await tx.payrollPeriod.updateMany({
        where: { id: bonus.payrollPeriodId, lockedAt: null },
        data: { updatedAt: new Date() },
      })
      if (claimed.count === 0) throw new Error('LOCKED')

      await tx.payrollBonus.delete({ where: { id } })

      const existingCalc = await tx.payrollCalculation.findUnique({
        where: { userId_payrollPeriodId: { userId: bonus.userId, payrollPeriodId: bonus.payrollPeriodId } },
      })
      if (
        existingCalc &&
        (existingCalc.source === 'edited' || existingCalc.source === 'excel') &&
        (bonus.status === 'approved' || bonus.status === 'included_in_payroll')
      ) {
        const cat = (bonus.notes ?? 'bonus').toLowerCase()
        const amt = Number(bonus.amount)
        const bonusDelta = cat !== 'overtime' && cat !== 'deduction' ? amt : 0
        const otDelta = cat === 'overtime' ? amt : 0
        const dedDelta = cat === 'deduction' ? amt : 0
        const newBonusAmount = Math.max(0, Number(existingCalc.bonusAmount) - bonusDelta)
        const newOvertimeEarnings = Math.max(0, Number(existingCalc.overtimeEarnings) - otDelta)
        const newTotalDeductions = Math.max(0, Number(existingCalc.totalDeductions) - dedDelta)
        const newGross =
          Number(existingCalc.baseSalary) +
          Number(existingCalc.positionAllowance) +
          Number(existingCalc.earningsAmount) +
          newOvertimeEarnings +
          newBonusAmount
        const newNet = Math.max(
          0,
          newGross - Number(existingCalc.alphaDeduction) - newTotalDeductions,
        )
        await tx.payrollCalculation.update({
          where: { id: existingCalc.id },
          data: {
            bonusAmount: newBonusAmount,
            overtimeEarnings: newOvertimeEarnings,
            totalDeductions: newTotalDeductions,
            grossSalary: newGross,
            netPay: newNet,
          },
        })
      }

      await tx.payrollAuditLog.create({
        data: {
          payrollPeriodId: bonus.payrollPeriodId,
          siteId,
          userId: bonus.userId,
          actorId: user.id,
          actorName: user.name,
          action: 'DELETE_ADJUSTMENT',
          summary: `Menghapus adjustment ${bonus.notes ?? 'bonus'} milik ${emp?.name ?? 'Karyawan'} (${bonus.reason}).`,
        },
      })

      const targetMonthKey = `${bonus.payrollPeriod.month.getUTCFullYear()}-${String(bonus.payrollPeriod.month.getUTCMonth() + 1).padStart(2, '0')}`
      await syncSitePayrollCalculations({
        siteId,
        monthKey: targetMonthKey,
        actorId: user.id,
        actorName: user.name,
        tx,
      })
    }, { timeout: 30000 })

    return NextResponse.json({ ok: true })
  } catch (err) {
    if (err instanceof Error && err.message === 'NOT_FOUND') {
      return NextResponse.json({ error: 'Adjustment not found' }, { status: 404 })
    }
    if (err instanceof Error && (err.message === 'LOCKED' || err.message.includes('Finalized & Locked'))) {
      return NextResponse.json({ error: 'Periode sudah Finalized & Locked.' }, { status: 409 })
    }
    console.error('[v0] Failed to delete adjustment:', err)
    return NextResponse.json({ error: 'Failed to delete adjustment' }, { status: 500 })
  }
}
