import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import {
  computePeriodWindow,
  formatCutoffLabel,
  syncSitePayrollCalculations,
} from '@/lib/payroll-engine'

const cutoffSchema = z.object({
  cutoffDay: z.enum(['15', '20', '25', 'end_of_month']),
  monthKey: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
})

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ siteId: string }> },
) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!canManagePayroll(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { siteId } = await context.params
  const parsed = cutoffSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid cut-off option' }, { status: 400 })
  }

  try {
    const site = await prisma.site.findUnique({
      where: { id: siteId },
      select: { id: true, code: true, cutoffDay: true },
    })
    if (!site) return NextResponse.json({ error: 'Site not found' }, { status: 404 })

    const currentWindow = computePeriodWindow(site.cutoffDay, { monthKey: parsed.data.monthKey })
    const window = computePeriodWindow(parsed.data.cutoffDay, { monthKey: parsed.data.monthKey })

    const result = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM sites WHERE id = ${siteId} FOR UPDATE`

      const lockedPeriod = await tx.payrollPeriod.findFirst({
        where: {
          siteId,
          lockedAt: { not: null },
          month: { in: [currentWindow.monthDate, window.monthDate] },
        },
        select: { id: true },
      })
      if (lockedPeriod) {
        throw new Error('LOCKED')
      }

      const period = await tx.payrollPeriod.findUnique({
        where: { siteId_month: { siteId, month: window.monthDate } },
        select: { id: true, lockedAt: true },
      })
      if (period) {
        const claimed = await tx.payrollPeriod.updateMany({
          where: { id: period.id, lockedAt: null },
          data: { startDate: window.startDate, endDate: window.endDate },
        })
        if (claimed.count === 0) {
          throw new Error('LOCKED')
        }
      }

      const updated = await tx.site.update({
        where: { id: siteId },
        data: { cutoffDay: parsed.data.cutoffDay },
        select: { id: true, cutoffDay: true },
      })

      await tx.payrollAuditLog.create({
        data: {
          payrollPeriodId: period?.id ?? null,
          siteId,
          actorId: user.id,
          actorName: user.name,
          action: 'SET_CUTOFF',
          summary: `Cut-off ${site.code} diubah menjadi ${formatCutoffLabel(parsed.data.cutoffDay)} (${window.cutoffRangeLabel}).`,
        },
      })

      return { updated, hasUnlockedPeriod: Boolean(period) }
    })

    if (result.hasUnlockedPeriod) {
      await syncSitePayrollCalculations({
        siteId,
        monthKey: window.monthKey,
        actorId: user.id,
        actorName: user.name,
      })
    }

    return NextResponse.json({ site: result.updated, window })
  } catch (err) {
    if (err instanceof Error && (err.message === 'LOCKED' || err.message.includes('Finalized & Locked'))) {
      return NextResponse.json(
        { error: 'Periode sudah Finalized & Locked. Cut-off tidak dapat diubah.' },
        { status: 409 },
      )
    }
    console.error('[v0] Failed to update site cutoff:', err)
    return NextResponse.json({ error: 'Failed to update cut-off' }, { status: 500 })
  }
}
