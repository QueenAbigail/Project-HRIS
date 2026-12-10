import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import {
  buildSiteValidationIssues,
  computePeriodWindow,
  normalizeCutoffDay,
  syncSitePayrollCalculations,
} from '@/lib/payroll-engine'

async function requirePayrollAccess() {
  const user = await getCurrentUser()
  if (!user) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }), user: null }
  if (!canManagePayroll(user.role)) {
    return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }), user: null }
  }
  return { error: null, user }
}

export async function GET(req: NextRequest) {
  const { error } = await requirePayrollAccess()
  if (error) return error

  const monthParam = req.nextUrl.searchParams.get('month') // optional YYYY-MM

  try {
    const sites = await prisma.site.findMany({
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
    })

    const rows = await Promise.all(
      sites.map(async (site) => {
        const window = computePeriodWindow(site.cutoffDay, { monthKey: monthParam })
        const period = await prisma.payrollPeriod.findUnique({
          where: { siteId_month: { siteId: site.id, month: window.monthDate } },
          include: {
            calculations: {
              select: {
                grossSalary: true,
                positionAllowance: true,
                earningsAmount: true,
                alphaDeduction: true,
                totalDeductions: true,
                netPay: true,
                needsHrAction: true,
              },
            },
          },
        })

        const calcs = period?.calculations ?? []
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

        const issues = await buildSiteValidationIssues(site.id, window, period?.notes)
        const unacknowledgedCount = issues.filter((i) => !i.acknowledged).length

        const isLocked = Boolean(period?.lockedAt)
        const status: 'locked' | 'draft' | 'not_synced' = isLocked
          ? 'locked'
          : calcs.length > 0
            ? 'draft'
            : 'not_synced'

        return {
          siteId: site.id,
          siteName: site.name,
          siteCode: site.code,
          cutoffDay: normalizeCutoffDay(site.cutoffDay),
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
          issueCount: issues.length,
          unacknowledgedIssueCount: unacknowledgedCount,
        }
      }),
    )

    return NextResponse.json({ sites: rows })
  } catch (err) {
    console.error('[v0] Failed to fetch payroll management overview:', err)
    return NextResponse.json({ error: 'Failed to load payroll management overview' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const { error, user } = await requirePayrollAccess()
  if (error || !user) return error!

  const body = (await req.json().catch(() => ({}))) as { monthKey?: string }

  try {
    const sites = await prisma.site.findMany({ select: { id: true, code: true } })
    let syncedSites = 0
    let skippedLockedSites = 0

    for (const site of sites) {
      try {
        await syncSitePayrollCalculations({
          siteId: site.id,
          monthKey: body.monthKey ?? null,
          actorId: user.id,
          actorName: user.name,
        })
        syncedSites += 1
      } catch (e) {
        if (e instanceof Error && e.message.includes('Finalized & Locked')) {
          skippedLockedSites += 1
        } else {
          throw e
        }
      }
    }

    return NextResponse.json({ syncedSites, skippedLockedSites })
  } catch (err) {
    console.error('[v0] Failed to sync all sites:', err)
    return NextResponse.json({ error: 'Failed to sync payroll across sites' }, { status: 500 })
  }
}
