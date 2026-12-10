import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import {
  computePeriodWindow,
  ensureSitePeriod,
  parsePeriodNotesMeta,
} from '@/lib/payroll-engine'

const ackSchema = z.object({
  issueIds: z.array(z.string().min(1)).min(1),
  note: z.string().max(300).optional(),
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

    const window = computePeriodWindow(site.cutoffDay, { monthKey: parsed.data.monthKey })
    const period = await ensureSitePeriod(site.id, window)

    const meta = parsePeriodNotesMeta(period.notes)
    const acknowledgedIssues = { ...(meta.acknowledgedIssues ?? {}) }
    const nowIso = new Date().toISOString()

    for (const id of parsed.data.issueIds) {
      acknowledgedIssues[id] = {
        acknowledgedBy: user.name,
        acknowledgedAt: nowIso,
        note: parsed.data.note?.trim() || undefined,
      }
    }

    await prisma.payrollPeriod.update({
      where: { id: period.id },
      data: {
        notes: JSON.stringify({ ...meta, acknowledgedIssues }),
      },
    })

    await prisma.payrollAuditLog.create({
      data: {
        payrollPeriodId: period.id,
        siteId,
        actorId: user.id,
        actorName: user.name,
        action: 'ACKNOWLEDGE_ISSUE',
        summary: `HR (${user.name}) mengonfirmasi review issue: ${parsed.data.issueIds.join(', ')}${parsed.data.note ? ` (${parsed.data.note})` : ''}.`,
      },
    })

    return NextResponse.json({ ok: true, acknowledgedIssues })
  } catch (err) {
    console.error('[v0] Failed to acknowledge issue:', err)
    return NextResponse.json({ error: 'Failed to acknowledge issue' }, { status: 500 })
  }
}
