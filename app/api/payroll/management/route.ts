import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import {
  getLastSyncedTimestamp,
  isValidMonthKey,
  resolveSitePeriodWindow,
  syncSitePayrollCalculations,
} from '@/lib/payroll-engine'

const syncAllSchema = z.object({
  monthKey: z.string().refine(isValidMonthKey, 'Invalid monthKey').nullable().optional(),
  siteIds: z.array(z.string().min(1)).optional(),
  background: z.boolean().optional(),
})

async function requirePayrollAccess() {
  const user = await getCurrentUser()
  if (!user) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }), user: null }
  if (!canManagePayroll(user.role)) {
    return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }), user: null }
  }
  return { error: null, user }
}

async function runInBatches<T, R>(
  items: T[],
  batchSize: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = []
  for (let i = 0; i < items.length; i += batchSize) {
    const chunk = items.slice(i, i + batchSize)
    const chunkResults = await Promise.all(chunk.map(worker))
    results.push(...chunkResults)
  }
  return results
}

export async function GET(req: NextRequest) {
  const { error, user } = await requirePayrollAccess()
  if (error || !user) return error!

  const monthParam = req.nextUrl.searchParams.get('month') // optional YYYY-MM
  if (monthParam && !isValidMonthKey(monthParam)) {
    return NextResponse.json({ error: 'Invalid month parameter' }, { status: 400 })
  }

  try {
    const [
      sites,
      baseUpdates,
      ruleUpdates,
      earningAssignUpdates,
      deductionAssignUpdates,
      userUpdates,
      swapUpdates,
      bonusUpdates,
      otRuleAgg,
      holidayAgg,
      earningAgg,
      deductionAgg,
      leaveAgg,
      bkoAgg,
      scheduleAgg,
      attendanceAgg,
    ] = await Promise.all([
      prisma.site.findMany({
        select: {
          id: true,
          name: true,
          code: true,
          cutoffDay: true,
          _count: {
            select: {
              users: { where: { status: 'ACTIVE' } },
            },
          },
        },
        orderBy: { name: 'asc' },
      }),
      prisma.salaryBase.groupBy({ by: ['siteId'], _max: { updatedAt: true } }),
      prisma.salaryRule.groupBy({ by: ['siteId'], _max: { updatedAt: true } }),
      prisma.payrollEarningAssignment.groupBy({ by: ['siteId'], _max: { updatedAt: true } }),
      prisma.deductionRuleSiteAssignment.groupBy({ by: ['siteId'], _max: { updatedAt: true } }),
      prisma.user.groupBy({
        by: ['siteId'],
        where: { status: 'ACTIVE' },
        _max: { updatedAt: true },
      }),
      prisma.shiftSwap.groupBy({
        by: ['siteId'],
        where: { status: 'Approved' },
        _max: { updatedAt: true },
      }),
      prisma.payrollBonus.groupBy({
        by: ['payrollPeriodId'],
        _max: { updatedAt: true },
      }),
      prisma.overtimeRule.aggregate({ _max: { updatedAt: true } }),
      prisma.payrollNationalHoliday.aggregate({ _max: { updatedAt: true } }),
      prisma.payrollEarning.aggregate({ _max: { updatedAt: true } }),
      prisma.deductionRule.aggregate({ _max: { updatedAt: true } }),
      prisma.leave.aggregate({ where: { status: 'Approved' }, _max: { updatedAt: true } }),
      prisma.bkoAssignment.aggregate({ where: { status: 'Aktif' }, _max: { updatedAt: true } }),
      prisma.schedule.aggregate({ _max: { updatedAt: true } }),
      prisma.attendance.aggregate({ _max: { actualCheckIn: true, actualCheckOut: true } }),
    ])

    const globalUpdatedTs = Math.max(
      otRuleAgg._max.updatedAt?.getTime() ?? 0,
      holidayAgg._max.updatedAt?.getTime() ?? 0,
      earningAgg._max.updatedAt?.getTime() ?? 0,
      deductionAgg._max.updatedAt?.getTime() ?? 0,
      leaveAgg._max.updatedAt?.getTime() ?? 0,
      bkoAgg._max.updatedAt?.getTime() ?? 0,
      scheduleAgg._max.updatedAt?.getTime() ?? 0,
      attendanceAgg._max.actualCheckIn?.getTime() ?? 0,
      attendanceAgg._max.actualCheckOut?.getTime() ?? 0,
    )

    const siteUpdatedBySite = new Map<string, number>()
    for (const row of [
      ...baseUpdates,
      ...ruleUpdates,
      ...earningAssignUpdates,
      ...deductionAssignUpdates,
      ...userUpdates,
      ...swapUpdates,
    ]) {
      const ts = row._max?.updatedAt?.getTime() ?? 0
      if (ts > (siteUpdatedBySite.get(row.siteId) ?? 0)) {
        siteUpdatedBySite.set(row.siteId, ts)
      }
    }

    const bonusUpdatedByPeriod = new Map<string, number>()
    for (const row of bonusUpdates) {
      if (!row.payrollPeriodId) continue
      const ts = row._max?.updatedAt?.getTime() ?? 0
      if (ts > (bonusUpdatedByPeriod.get(row.payrollPeriodId) ?? 0)) {
        bonusUpdatedByPeriod.set(row.payrollPeriodId, ts)
      }
    }

    const periodSelect = {
      id: true,
      notes: true,
      lockedAt: true,
      calculations: {
        select: {
          grossSalary: true,
          positionAllowance: true,
          earningsAmount: true,
          alphaDeduction: true,
          totalDeductions: true,
          netPay: true,
          needsHrAction: true,
          calculatedAt: true,
        },
      },
    } as const

    // Resolve all site windows + periods in parallel batches instead of serial loop (Opsi 1C)
    const siteSnapshots = await runInBatches(sites, 5, async (site) => {
      const window = await resolveSitePeriodWindow(site.id, site.cutoffDay, {
        monthKey: monthParam,
      })
      const period = await prisma.payrollPeriod.findUnique({
        where: { siteId_month: { siteId: site.id, month: window.monthDate } },
        select: periodSelect,
      })
      return { site, window, period }
    })

    // Initialize only truly empty unlocked periods in parallel batches
    const emptyTargets = siteSnapshots.filter(
      ({ site, period }) => !period?.lockedAt && site._count.users > 0 && (!period || period.calculations.length === 0),
    )

    if (emptyTargets.length > 0) {
      await runInBatches(emptyTargets, 4, async (entry) => {
        await syncSitePayrollCalculations({
          siteId: entry.site.id,
          monthKey: entry.window.monthKey,
          actorId: user.id,
          actorName: user.name,
          recordAuditLog: false,
        })
        entry.period = await prisma.payrollPeriod.findUnique({
          where: { siteId_month: { siteId: entry.site.id, month: entry.window.monthDate } },
          select: periodSelect,
        })
      })
    }

    const todayDay = new Date().getUTCDate()
    const staleSiteIds: string[] = []

    const rows = siteSnapshots.map(({ site, window, period }) => {
      const calcs = period?.calculations ?? []
      const lastSyncedTs = getLastSyncedTimestamp(period?.notes, calcs)
      const latestInputTs = Math.max(
        siteUpdatedBySite.get(site.id) ?? 0,
        period ? (bonusUpdatedByPeriod.get(period.id) ?? 0) : 0,
        globalUpdatedTs,
      )

      if (
        !period?.lockedAt &&
        site._count.users > 0 &&
        calcs.length > 0 &&
        (calcs.length !== site._count.users || (latestInputTs > 0 && latestInputTs > lastSyncedTs))
      ) {
        staleSiteIds.push(site.id)
      }

      const grossPayroll = calcs.reduce((sum, c) => sum + Number(c.grossSalary), 0)
      const allowanceAmount = calcs.reduce(
        (sum, c) => sum + Number(c.positionAllowance) + Number(c.earningsAmount),
        0,
      )
      const deductionsAmount = calcs.reduce(
        (sum, c) => sum + Number(c.alphaDeduction) + Number(c.totalDeductions),
        0,
      )
      const netPayroll = calcs.reduce((sum, c) => sum + Number(c.netPay), 0)
      const needsActionCount = calcs.filter((c) => c.needsHrAction).length

      const isLocked = Boolean(period?.lockedAt)
      const normalizedCutoff = window.cutoffDay
      const status: 'locked' | 'draft' | 'ongoing' = isLocked
        ? 'locked'
        : normalizedCutoff === 'end_of_month' && todayDay >= 27
          ? 'draft'
          : 'ongoing'

      return {
        siteId: site.id,
        siteName: site.name,
        siteCode: site.code,
        cutoffDay: normalizedCutoff,
        cutoffLabel: window.cutoffLabel,
        monthKey: window.monthKey,
        monthLabel: window.monthLabel,
        cutoffRange: window.cutoffRangeLabel,
        employees: site._count.users,
        syncedEmployees: calcs.length,
        grossPayroll,
        allowanceAmount,
        deductionsAmount,
        netPayroll,
        status,
        lockedAt: period?.lockedAt ? period.lockedAt.toISOString() : null,
        issueCount: needsActionCount,
        unacknowledgedIssueCount: needsActionCount,
      }
    })

    return NextResponse.json({ sites: rows, staleSiteIds })
  } catch (err) {
    console.error('[v0] Failed to fetch payroll management overview:', err)
    return NextResponse.json({ error: 'Failed to load payroll management overview' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const { error, user } = await requirePayrollAccess()
  if (error || !user) return error!

  const rawBody = await req.json().catch(() => ({}))
  const parsed = syncAllSchema.safeParse(rawBody && typeof rawBody === 'object' ? rawBody : {})
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid input' }, { status: 400 })
  }
  const monthKey = parsed.data.monthKey ?? null
  const requestedSiteIds = parsed.data.siteIds
  const recordAuditLog = !parsed.data.background

  try {
    const sites = await prisma.site.findMany({
      where: requestedSiteIds?.length ? { id: { in: requestedSiteIds } } : undefined,
      select: { id: true, code: true },
    })

    const results = await runInBatches(sites, 4, async (site) => {
      try {
        await syncSitePayrollCalculations({
          siteId: site.id,
          monthKey,
          actorId: user.id,
          actorName: user.name,
          recordAuditLog,
        })
        return 'synced' as const
      } catch (e) {
        if (e instanceof Error && e.message.includes('Finalized & Locked')) {
          return 'locked' as const
        }
        throw e
      }
    })

    const syncedSites = results.filter((r) => r === 'synced').length
    const skippedLockedSites = results.filter((r) => r === 'locked').length

    return NextResponse.json({ syncedSites, skippedLockedSites })
  } catch (err) {
    console.error('[v0] Failed to sync all sites:', err)
    return NextResponse.json({ error: 'Failed to sync payroll across sites' }, { status: 500 })
  }
}
