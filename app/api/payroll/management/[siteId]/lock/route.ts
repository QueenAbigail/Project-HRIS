import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import {
  buildSiteValidationIssues,
  computePeriodWindow,
  ensureSitePeriod,
} from '@/lib/payroll-engine'

const lockSchema = z.object({
  monthKey: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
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
  const rawBody = await req.json().catch(() => ({}))
  const parsed = lockSchema.safeParse(rawBody && typeof rawBody === 'object' ? rawBody : {})
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid input' }, { status: 400 })
  }

  try {
    const site = await prisma.site.findUnique({
      where: { id: siteId },
      select: { id: true, code: true, name: true, cutoffDay: true },
    })
    if (!site) return NextResponse.json({ error: 'Site not found' }, { status: 404 })

    const window = computePeriodWindow(site.cutoffDay, { monthKey: parsed.data.monthKey })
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
    const locked = await prisma.$transaction(async (tx) => {
      const claim = await tx.payrollPeriod.updateMany({
        where: { id: period.id, lockedAt: null },
        data: {
          status: 'approved',
          approvedBy: user.id,
          approvedAt: now,
          lockedBy: user.id,
          lockedAt: now,
        },
      })
      if (claim.count === 0) return false

      await tx.payrollCalculation.updateMany({
        where: { payrollPeriodId: period.id },
        data: {
          status: 'approved_for_payment',
          approvedAt: now,
        },
      })
      await tx.payrollAuditLog.create({
        data: {
          payrollPeriodId: period.id,
          siteId: site.id,
          actorId: user.id,
          actorName: user.name,
          action: 'FINALIZE_LOCK',
          summary: `Periode ${window.monthLabel} (${site.code}) di-Finalize & Lock oleh ${user.name}. Proteksi anti-backdate aktif.`,
        },
      })
      return true
    })

    if (!locked) {
      return NextResponse.json({ error: 'Periode sudah Finalized & Locked.' }, { status: 409 })
    }

    return NextResponse.json({ locked: true, lockedAt: now.toISOString() })
  } catch (err) {
    console.error('[v0] Failed to finalize & lock period:', err)
    return NextResponse.json({ error: 'Failed to finalize & lock period' }, { status: 500 })
  }
}
