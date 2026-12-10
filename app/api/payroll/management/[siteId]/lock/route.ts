import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import {
  buildSiteValidationIssues,
  computePeriodWindow,
  ensureSitePeriod,
} from '@/lib/payroll-engine'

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
  const body = (await req.json().catch(() => ({}))) as { monthKey?: string }

  try {
    const site = await prisma.site.findUnique({
      where: { id: siteId },
      select: { id: true, code: true, name: true, cutoffDay: true },
    })
    if (!site) return NextResponse.json({ error: 'Site not found' }, { status: 404 })

    const window = computePeriodWindow(site.cutoffDay, { monthKey: body.monthKey })
    const period = await ensureSitePeriod(site.id, window)

    if (period.lockedAt) {
      return NextResponse.json({ error: 'Periode sudah Finalized & Locked.' }, { status: 409 })
    }

    const issues = await buildSiteValidationIssues(site.id, window, period.notes)
    const unacknowledged = issues.filter((i) => !i.acknowledged)
    if (unacknowledged.length > 0) {
      return NextResponse.json(
        {
          error: `Masih ada ${unacknowledged.length} item di Issues & Validation yang belum di-review/konfirmasi HR.`,
          unacknowledgedIssues: unacknowledged,
        },
        { status: 409 },
      )
    }

    const now = new Date()
    await prisma.$transaction([
      prisma.payrollPeriod.update({
        where: { id: period.id },
        data: {
          status: 'approved',
          approvedBy: user.id,
          approvedAt: now,
          lockedBy: user.id,
          lockedAt: now,
        },
      }),
      prisma.payrollCalculation.updateMany({
        where: { payrollPeriodId: period.id },
        data: {
          status: 'approved_for_payment',
          approvedAt: now,
        },
      }),
      prisma.payrollAuditLog.create({
        data: {
          payrollPeriodId: period.id,
          siteId: site.id,
          actorId: user.id,
          actorName: user.name,
          action: 'FINALIZE_LOCK',
          summary: `Periode ${window.monthLabel} (${site.code}) di-Finalize & Lock oleh ${user.name}. Proteksi anti-backdate aktif.`,
        },
      }),
    ])

    return NextResponse.json({ locked: true, lockedAt: now.toISOString() })
  } catch (err) {
    console.error('[v0] Failed to finalize & lock period:', err)
    return NextResponse.json({ error: 'Failed to finalize & lock period' }, { status: 500 })
  }
}
