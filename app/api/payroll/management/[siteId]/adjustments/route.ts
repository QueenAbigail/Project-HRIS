import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import {
  computePeriodWindow,
  ensureSitePeriod,
  syncSitePayrollCalculations,
} from '@/lib/payroll-engine'

const addAdjustmentSchema = z.object({
  userId: z.string().min(1),
  category: z.enum(['bonus', 'overtime', 'deduction']),
  amount: z.number().positive(),
  reason: z.string().trim().min(1).max(300),
  monthKey: z.string().optional(),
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
    const [site, targetEmp] = await Promise.all([
      prisma.site.findUnique({ where: { id: siteId }, select: { id: true, code: true, cutoffDay: true } }),
      prisma.user.findUnique({ where: { id: parsed.data.userId }, select: { id: true, name: true, siteId: true } }),
    ])
    if (!site || !targetEmp || targetEmp.siteId !== siteId) {
      return NextResponse.json({ error: 'Employee or site not found' }, { status: 404 })
    }

    const window = computePeriodWindow(site.cutoffDay, { monthKey: parsed.data.monthKey })
    const period = await ensureSitePeriod(site.id, window)
    if (period.lockedAt) {
      return NextResponse.json({ error: 'Periode sudah Finalized & Locked.' }, { status: 409 })
    }

    const bonus = await prisma.$transaction(async (tx) => {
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

      return created
    })

    await syncSitePayrollCalculations({
      siteId,
      monthKey: window.monthKey,
      actorId: user.id,
      actorName: user.name,
    })

    return NextResponse.json({ adjustment: bonus }, { status: 201 })
  } catch (err) {
    if (err instanceof Error && err.message === 'LOCKED') {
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
    const bonus = await prisma.payrollBonus.findUnique({
      where: { id },
      include: { payrollPeriod: { select: { id: true, siteId: true, lockedAt: true, month: true } } },
    })
    if (!bonus || bonus.payrollPeriod.siteId !== siteId) {
      return NextResponse.json({ error: 'Adjustment not found' }, { status: 404 })
    }
    if (bonus.payrollPeriod.lockedAt) {
      return NextResponse.json({ error: 'Periode sudah Finalized & Locked.' }, { status: 409 })
    }

    const emp = await prisma.user.findUnique({ where: { id: bonus.userId }, select: { name: true } })

    await prisma.$transaction(async (tx) => {
      const claimed = await tx.payrollPeriod.updateMany({
        where: { id: bonus.payrollPeriodId, lockedAt: null },
        data: { updatedAt: new Date() },
      })
      if (claimed.count === 0) throw new Error('LOCKED')

      await tx.payrollBonus.delete({ where: { id } })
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
    })

    const targetMonthKey = `${bonus.payrollPeriod.month.getUTCFullYear()}-${String(bonus.payrollPeriod.month.getUTCMonth() + 1).padStart(2, '0')}`
    await syncSitePayrollCalculations({
      siteId,
      monthKey: targetMonthKey,
      actorId: user.id,
      actorName: user.name,
    })

    return NextResponse.json({ ok: true })
  } catch (err) {
    if (err instanceof Error && err.message === 'LOCKED') {
      return NextResponse.json({ error: 'Periode sudah Finalized & Locked.' }, { status: 409 })
    }
    console.error('[v0] Failed to delete adjustment:', err)
    return NextResponse.json({ error: 'Failed to delete adjustment' }, { status: 500 })
  }
}
