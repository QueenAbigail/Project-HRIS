import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import {
  ensureSitePeriod,
  isValidMonthKey,
  parsePeriodNotesMeta,
  resolveSitePeriodWindow,
} from '@/lib/payroll-engine'

const ackSchema = z.object({
  issueIds: z
    .array(
      z.enum([
        'CUTOFF_TRANSITION',
        'SITE_SCHEDULE_GAP',
        'MISSING_EMPLOYEE_SCHEDULE',
        'MISSING_SALARY_RULE',
        'NEW_HIRE_PRORATE',
      ]),
    )
    .min(1),
  note: z.string().max(300).optional(),
  monthKey: z.string().refine(isValidMonthKey, 'Invalid monthKey').optional(),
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
  const parsed = ackSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid input' }, { status: 400 })
  }

  try {
    const site = await prisma.site.findUnique({
      where: { id: siteId },
      select: { id: true, code: true, cutoffDay: true },
    })
    if (!site) return NextResponse.json({ error: 'Site not found' }, { status: 404 })

    const window = await resolveSitePeriodWindow(site.id, site.cutoffDay, {
      monthKey: parsed.data.monthKey,
    })
    const period = await ensureSitePeriod(site.id, window)
    if (period.lockedAt) {
      return NextResponse.json(
        { error: 'Periode sudah Finalized & Locked. Acknowledgement tidak dapat diubah.' },
        { status: 409 },
      )
    }

    const nowIso = new Date().toISOString()
    const acknowledgedIssues = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ notes: string | null; lockedAt: Date | null }>>`
        SELECT notes, "lockedAt" FROM payroll_periods WHERE id = ${period.id} FOR UPDATE
      `
      const current = rows[0]
      if (!current || current.lockedAt) {
        throw new Error('LOCKED')
      }

      const meta = parsePeriodNotesMeta(current.notes)
      const nextAck: Record<
        string,
        { acknowledgedBy: string; acknowledgedAt: string; note?: string }
      > = Object.assign(Object.create(null), meta.acknowledgedIssues ?? {})

      for (const id of parsed.data.issueIds) {
        nextAck[id] = {
          acknowledgedBy: user.name,
          acknowledgedAt: nowIso,
          note: parsed.data.note?.trim() || undefined,
        }
      }

      const cleanAck = Object.fromEntries(Object.entries(nextAck))
      await tx.payrollPeriod.update({
        where: { id: period.id },
        data: {
          notes: JSON.stringify({ ...meta, acknowledgedIssues: cleanAck }),
        },
      })

      await tx.payrollAuditLog.create({
        data: {
          payrollPeriodId: period.id,
          siteId,
          actorId: user.id,
          actorName: user.name,
          action: 'ACKNOWLEDGE_ISSUE',
          summary: `HR (${user.name}) mengonfirmasi review issue: ${parsed.data.issueIds.join(', ')}${parsed.data.note ? ` (${parsed.data.note})` : ''}.`,
        },
      })

      return cleanAck
    })

    return NextResponse.json({ ok: true, acknowledgedIssues })
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Invalid monthKey')) {
      return NextResponse.json({ error: 'Invalid monthKey' }, { status: 400 })
    }
    if (err instanceof Error && err.message === 'LOCKED') {
      return NextResponse.json(
        { error: 'Periode sudah Finalized & Locked. Acknowledgement tidak dapat diubah.' },
        { status: 409 },
      )
    }
    console.error('[v0] Failed to acknowledge issue:', err)
    return NextResponse.json({ error: 'Failed to acknowledge issue' }, { status: 500 })
  }
}
