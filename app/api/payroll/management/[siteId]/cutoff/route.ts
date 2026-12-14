import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import {
  computePeriodWindow,
  formatCutoffLabel,
  isValidMonthKey,
  syncSitePayrollCalculations,
} from '@/lib/payroll-engine'
import { isValidCutoffOption } from '@/lib/payroll-cutoff'

const cutoffSchema = z.object({
  cutoffDay: z.string().refine(isValidCutoffOption, 'Invalid cut-off option'),
  monthKey: z.string().refine(isValidMonthKey, 'Invalid monthKey').optional(),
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
    const result = await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT id FROM sites WHERE id = ${siteId} FOR UPDATE`

        const site = await tx.site.findUnique({
          where: { id: siteId },
          select: { id: true, code: true, cutoffDay: true },
        })
        if (!site) throw new Error('SITE_NOT_FOUND')

        const window = computePeriodWindow(parsed.data.cutoffDay, { monthKey: parsed.data.monthKey })
        const cutoffChanged = site.cutoffDay !== parsed.data.cutoffDay

        const lockedAnyPeriod = await tx.payrollPeriod.findFirst({
          where: { siteId, lockedAt: { not: null } },
          select: { id: true },
        })
        if (lockedAnyPeriod && cutoffChanged) {
          throw new Error('LOCKED_HISTORICAL')
        }

        const unlockedPeriods = await tx.payrollPeriod.findMany({
          where: { siteId, lockedAt: null },
          select: { id: true, month: true },
        })
        const periodIdsToResync: Array<{ id: string; monthKey: string }> = []
        for (const p of unlockedPeriods) {
          const pMonthKey = `${p.month.getUTCFullYear()}-${String(p.month.getUTCMonth() + 1).padStart(2, '0')}`
          const pWin = computePeriodWindow(parsed.data.cutoffDay, { monthKey: pMonthKey })
          await tx.payrollPeriod.update({
            where: { id: p.id },
            data: { startDate: pWin.startDate, endDate: pWin.endDate },
          })
          const isTarget = p.month.getTime() === window.monthDate.getTime()
          if (isTarget) {
            periodIdsToResync.push({ id: p.id, monthKey: pMonthKey })
          } else if (cutoffChanged) {
            const calcCount = await tx.payrollCalculation.count({ where: { payrollPeriodId: p.id } })
            if (calcCount > 0) {
              periodIdsToResync.push({ id: p.id, monthKey: pMonthKey })
            }
          }
        }

        const updated = await tx.site.update({
          where: { id: siteId },
          data: { cutoffDay: parsed.data.cutoffDay },
          select: { id: true, cutoffDay: true },
        })

        const targetPeriod = unlockedPeriods.find(
          (p) => p.month.getTime() === window.monthDate.getTime(),
        )

        await tx.payrollAuditLog.create({
          data: {
            payrollPeriodId: targetPeriod?.id ?? null,
            siteId,
            actorId: user.id,
            actorName: user.name,
            action: 'SET_CUTOFF',
            summary: `Cut-off ${site.code} diubah menjadi ${formatCutoffLabel(parsed.data.cutoffDay)} (${window.cutoffRangeLabel}).`,
          },
        })

        for (const p of periodIdsToResync) {
          await syncSitePayrollCalculations({
            siteId,
            monthKey: p.monthKey,
            actorId: user.id,
            actorName: user.name,
            tx,
          })
        }

        return { updated, window }
      },
      { timeout: 30000 },
    )

    return NextResponse.json({ site: result.updated, window: result.window })
  } catch (err) {
    if (err instanceof Error && err.message === 'SITE_NOT_FOUND') {
      return NextResponse.json({ error: 'Site not found' }, { status: 404 })
    }
    if (err instanceof Error && err.message === 'LOCKED_HISTORICAL') {
      return NextResponse.json(
        { error: 'Site sudah memiliki periode Finalized & Locked. Cut-off site tidak dapat diubah.' },
        { status: 409 },
      )
    }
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
