import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import { syncSitePayrollCalculations } from '@/lib/payroll-engine'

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
  const body = (await req.json().catch(() => ({}))) as {
    monthKey?: string
    forceOverwriteEdited?: boolean
  }

  try {
    const result = await syncSitePayrollCalculations({
      siteId,
      monthKey: body.monthKey ?? null,
      actorId: user.id,
      actorName: user.name,
      forceOverwriteEdited: Boolean(body.forceOverwriteEdited),
    })
    return NextResponse.json({
      syncedCount: result.syncedCount,
      skippedProtectedCount: result.skippedProtectedCount,
      monthKey: result.window.monthKey,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to sync site payroll'
    const status = msg.includes('Finalized & Locked') ? 409 : 500
    return NextResponse.json({ error: msg }, { status })
  }
}
