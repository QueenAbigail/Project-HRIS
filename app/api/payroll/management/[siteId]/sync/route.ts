import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import { syncSitePayrollCalculations } from '@/lib/payroll-engine'

const syncSchema = z.object({
  monthKey: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
  forceOverwriteEdited: z.boolean().optional(),
  background: z.boolean().optional(),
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
  const parsed = syncSchema.safeParse(rawBody && typeof rawBody === 'object' ? rawBody : {})
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid input' }, { status: 400 })
  }

  try {
    const result = await syncSitePayrollCalculations({
      siteId,
      monthKey: parsed.data.monthKey ?? null,
      actorId: user.id,
      actorName: user.name,
      forceOverwriteEdited: Boolean(parsed.data.forceOverwriteEdited),
      recordAuditLog: !parsed.data.background,
    })
    return NextResponse.json({
      syncedCount: result.syncedCount,
      skippedProtectedCount: result.skippedProtectedCount,
      monthKey: result.window.monthKey,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : ''
    if (msg === 'Site not found') {
      return NextResponse.json({ error: 'Site not found' }, { status: 404 })
    }
    if (msg.startsWith('Invalid monthKey')) {
      return NextResponse.json({ error: 'Invalid monthKey' }, { status: 400 })
    }
    if (msg.includes('Finalized & Locked')) {
      return NextResponse.json({ error: msg }, { status: 409 })
    }
    console.error('[v0] Failed to sync site payroll:', err)
    return NextResponse.json({ error: 'Failed to sync site payroll' }, { status: 500 })
  }
}
