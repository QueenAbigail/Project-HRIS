import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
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

const editEmployeeSchema = z.object({
  monthKey: z.string().refine(isValidMonthKey, 'Invalid monthKey').optional(),
  effectiveDays: z.number().int().min(0).max(62),
  presentDays: z.number().int().min(0).max(62),
  alphaDays: z.number().int().min(0).max(62),
  baseSalary: z.number().min(0),
  positionAllowance: z.number().min(0),
  earningsAmount: z.number().min(0),
  overtimeEarnings: z.number().min(0),
  totalDeductions: z.number().min(0),
  note: z.string().max(300).optional(),
})

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ siteId: string; userId: string }> },
) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!canManagePayroll(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { siteId, userId } = await context.params
  const parsed = editEmployeeSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 })
  }

  try {
    const alphaDeduction =
      parsed.data.effectiveDays > 0 && parsed.data.alphaDays > 0 && parsed.data.baseSalary > 0
        ? Math.round((parsed.data.baseSalary / parsed.data.effectiveDays) * parsed.data.alphaDays)
        : 0

    const updated = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM sites WHERE id = ${siteId} FOR UPDATE`

      const [site, targetEmp] = await Promise.all([
        tx.site.findUnique({ where: { id: siteId }, select: { id: true, code: true, cutoffDay: true } }),
        tx.user.findUnique({ where: { id: userId }, select: { id: true, name: true, siteId: true } }),
      ])
      if (!site || !targetEmp || targetEmp.siteId !== siteId) {
        throw new Error('NOT_FOUND')
      }

      const window = await resolveSitePeriodWindow(site.id, site.cutoffDay, {
        monthKey: parsed.data.monthKey,
        db: tx,
      })
      const period = await ensureSitePeriod(site.id, window, tx)

      await tx.$executeRaw`SELECT id FROM payroll_periods WHERE id = ${period.id} FOR UPDATE`
      const claimed = await tx.payrollPeriod.updateMany({
        where: { id: period.id, lockedAt: null },
        data: { updatedAt: new Date() },
      })
      if (claimed.count === 0) {
        throw new Error('LOCKED')
      }

      const existing = await tx.payrollCalculation.findUnique({
        where: { userId_payrollPeriodId: { userId, payrollPeriodId: period.id } },
      })

      let bonusAmount = existing ? Number(existing.bonusAmount) : 0
      if (!existing) {
        const approvedBonuses = await tx.payrollBonus.findMany({
          where: {
            payrollPeriodId: period.id,
            userId,
            status: { in: ['approved', 'included_in_payroll'] },
          },
        })
        bonusAmount = approvedBonuses
          .filter((b) => {
            const cat = (b.notes ?? 'bonus').toLowerCase()
            return cat !== 'overtime' && cat !== 'deduction'
          })
          .reduce((acc, b) => acc + Number(b.amount), 0)
      }

      const grossSalary =
        parsed.data.baseSalary +
        parsed.data.positionAllowance +
        parsed.data.earningsAmount +
        parsed.data.overtimeEarnings +
        bonusAmount
      const netPay = Math.max(0, grossSalary - alphaDeduction - parsed.data.totalDeductions)

      const calc = await tx.payrollCalculation.upsert({
        where: { userId_payrollPeriodId: { userId, payrollPeriodId: period.id } },
        create: {
          userId,
          payrollPeriodId: period.id,
          effectiveDays: parsed.data.effectiveDays,
          presentDays: parsed.data.presentDays,
          alphaDays: parsed.data.alphaDays,
          alphaDeduction,
          baseSalary: parsed.data.baseSalary,
          positionAllowance: parsed.data.positionAllowance,
          earningsAmount: parsed.data.earningsAmount,
          overtimeEarnings: parsed.data.overtimeEarnings,
          bonusAmount,
          totalDeductions: parsed.data.totalDeductions,
          grossSalary,
          netPay,
          source: 'edited',
          needsHrAction: false,
          hrActionNote: parsed.data.note || 'Diedit manual oleh HR',
        },
        update: {
          effectiveDays: parsed.data.effectiveDays,
          presentDays: parsed.data.presentDays,
          alphaDays: parsed.data.alphaDays,
          alphaDeduction,
          baseSalary: parsed.data.baseSalary,
          positionAllowance: parsed.data.positionAllowance,
          earningsAmount: parsed.data.earningsAmount,
          overtimeEarnings: parsed.data.overtimeEarnings,
          fixedOtHours: 0,
          holidayOtHours: 0,
          bkoOtHours: 0,
          earningsSnapshot: Prisma.DbNull,
          deductionsSnapshot: Prisma.DbNull,
          overtimeSnapshot: Prisma.DbNull,
          totalDeductions: parsed.data.totalDeductions,
          grossSalary,
          netPay,
          source: 'edited',
          needsHrAction: false,
          hrActionNote: parsed.data.note || 'Diedit manual oleh HR',
        },
      })

      await tx.payrollAuditLog.create({
        data: {
          payrollPeriodId: period.id,
          siteId,
          userId,
          actorId: user.id,
          actorName: user.name,
          action: 'EDIT_EMPLOYEE',
          summary: `Edit manual payroll ${targetEmp.name} (Net Pay Rp ${netPay.toLocaleString('id-ID')})${parsed.data.note ? ` — ${parsed.data.note}` : ''}. Ditandai source = edited.`,
        },
      })

      return calc
    })

    return NextResponse.json({ calculation: updated })
  } catch (err) {
    if (err instanceof Error && err.message === 'NOT_FOUND') {
      return NextResponse.json({ error: 'Employee or site not found' }, { status: 404 })
    }
    if (err instanceof Error && err.message === 'LOCKED') {
      return NextResponse.json({ error: 'Periode sudah Finalized & Locked.' }, { status: 409 })
    }
    console.error('[v0] Failed to edit employee payroll:', err)
    return NextResponse.json({ error: 'Failed to update employee payroll' }, { status: 500 })
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ siteId: string; userId: string }> },
) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!canManagePayroll(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { siteId, userId } = await context.params
  const monthKey = req.nextUrl.searchParams.get('month')
  if (monthKey && !isValidMonthKey(monthKey)) {
    return NextResponse.json({ error: 'Invalid month parameter' }, { status: 400 })
  }

  try {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM sites WHERE id = ${siteId} FOR UPDATE`

      const [site, targetEmp] = await Promise.all([
        tx.site.findUnique({ where: { id: siteId }, select: { id: true, code: true, cutoffDay: true } }),
        tx.user.findUnique({ where: { id: userId }, select: { id: true, name: true, siteId: true, status: true } }),
      ])
      if (!site || !targetEmp || targetEmp.siteId !== siteId) {
        throw new Error('NOT_FOUND')
      }
      if (targetEmp.status !== 'ACTIVE') {
        throw new Error('INACTIVE_EMPLOYEE')
      }

      const window = await resolveSitePeriodWindow(site.id, site.cutoffDay, {
        monthKey,
        db: tx,
      })
      const period = await ensureSitePeriod(site.id, window, tx)

      await tx.$executeRaw`SELECT id FROM payroll_periods WHERE id = ${period.id} FOR UPDATE`
      const claimed = await tx.payrollPeriod.updateMany({
        where: { id: period.id, lockedAt: null },
        data: { updatedAt: new Date() },
      })
      if (claimed.count === 0) {
        throw new Error('LOCKED')
      }

      await tx.payrollCalculation.deleteMany({
        where: { userId, payrollPeriodId: period.id },
      })

      await syncSitePayrollCalculations({
        siteId,
        monthKey: window.monthKey,
        actorId: user.id,
        actorName: user.name,
        recordAuditLog: false,
        tx,
      })

      await tx.payrollAuditLog.create({
        data: {
          payrollPeriodId: period.id,
          siteId,
          userId,
          actorId: user.id,
          actorName: user.name,
          action: 'RESET_TO_AUTO',
          summary: `Reset payroll ${targetEmp.name} kembali ke perhitungan otomatis absensi & jadwal.`,
        },
      })
    })

    return NextResponse.json({ ok: true })
  } catch (err) {
    if (err instanceof Error && err.message === 'NOT_FOUND') {
      return NextResponse.json({ error: 'Employee or site not found' }, { status: 404 })
    }
    if (err instanceof Error && err.message === 'INACTIVE_EMPLOYEE') {
      return NextResponse.json(
        { error: 'Karyawan non-aktif tidak dapat di-reset ke perhitungan otomatis agar data payroll tidak hilang.' },
        { status: 409 },
      )
    }
    if (err instanceof Error && err.message === 'LOCKED') {
      return NextResponse.json({ error: 'Periode sudah Finalized & Locked.' }, { status: 409 })
    }
    console.error('[v0] Failed to reset employee payroll:', err)
    return NextResponse.json({ error: 'Failed to reset employee payroll' }, { status: 500 })
  }
}
