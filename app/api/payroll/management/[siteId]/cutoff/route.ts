import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import { computePeriodWindow, formatCutoffLabel } from '@/lib/payroll-engine'

const cutoffSchema = z.object({
  cutoffDay: z.enum(['15', '20', '25', 'end_of_month']),
  monthKey: z.string().optional(),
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

    const updated = await prisma.site.update({
      where: { id: siteId },
      data: { cutoffDay: parsed.data.cutoffDay },
      select: { id: true, cutoffDay: true },
    })

    const window = computePeriodWindow(updated.cutoffDay, { monthKey: parsed.data.monthKey })
    const period = await prisma.payrollPeriod.findUnique({
      where: { siteId_month: { siteId, month: window.monthDate } },
      select: { id: true, lockedAt: true },
    })

    if (period && !period.lockedAt) {
      await prisma.payrollPeriod.update({
        where: { id: period.id },
        data: { startDate: window.startDate, endDate: window.endDate },
      })
    }

    await prisma.payrollAuditLog.create({
      data: {
        payrollPeriodId: period?.id ?? null,
        siteId,
        actorId: user.id,
        actorName: user.name,
        action: 'SET_CUTOFF',
        summary: `Cut-off ${site.code} diubah menjadi ${formatCutoffLabel(parsed.data.cutoffDay)} (${window.cutoffRangeLabel}).`,
      },
    })

    return NextResponse.json({ site: updated, window })
  } catch (err) {
    console.error('[v0] Failed to update site cutoff:', err)
    return NextResponse.json({ error: 'Failed to update cut-off' }, { status: 500 })
  }
}
