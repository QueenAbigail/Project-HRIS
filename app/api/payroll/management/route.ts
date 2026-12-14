import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import {
  computePeriodWindow,
  ensureSitePeriod,
  isValidMonthKey,
  normalizeCutoffDay,
  syncSitePayrollCalculations,
} from '@/lib/payroll-engine'

const syncAllSchema = z.object({
  monthKey: z.string().refine(isValidMonthKey, 'Invalid monthKey').nullable().optional(),
})

async function requirePayrollAccess() {
  const user = await getCurrentUser()
  if (!user) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }), user: null }
  if (!canManagePayroll(user.role)) {
    return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }), user: null }
  }
  return { error: null, user }
}

export async function GET(req: NextRequest) {
  const { error, user } = await requirePayrollAccess()
  if (error || !user) return error!

  const monthParam = req.nextUrl.searchParams.get('month') // optional YYYY-MM
  if (monthParam && !isValidMonthKey(monthParam)) {
    return NextResponse.json({ error: 'Invalid month parameter' }, { status: 400 })
  }

  try {
    const [sites, baseUpdates, ruleUpdates, otRuleAgg, holidayAgg] = await Promise.all([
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
      prisma.salaryBase.groupBy({
        by: ['siteId'],
        _max: { updatedAt: true },
      }),
      prisma.salaryRule.groupBy({
        by: ['siteId'],
        _max: { updatedAt: true },
      }),
      prisma.overtimeRule.aggregate({
        _max: { updatedAt: true },
      }),
      prisma.payrollNationalHoliday.aggregate({
        _max: { updatedAt: true },
      }),
    ])

    const globalRuleUpdatedTs = Math.max(
      otRuleAgg._max.updatedAt?.getTime() ?? 0,
      holidayAgg._max.updatedAt?.getTime() ?? 0,
    )

    const salaryUpdatedBySite = new Map<string, number>()
    for (const row of [...baseUpdates, ...ruleUpdates]) {
      const ts = row._max.updatedAt?.getTime() ?? 0
      if (ts > (salaryUpdatedBySite.get(row.siteId) ?? 0)) {
        salaryUpdatedBySite.set(row.siteId, ts)
      }
    }

    const rows: Array<{
      siteId: string
      siteName: string
      siteCode: string
      cutoffDay: string
      cutoffLabel: string
      monthKey: string
      monthLabel: string
      cutoffRange: string
      employees: number
      syncedEmployees: number
      grossPayroll: number
      allowanceAmount: number
      deductionsAmount: number
      netPayroll: number
      status: 'locked' | 'draft' | 'ongoing'
      lockedAt: string | null
      issueCount: number
      unacknowledgedIssueCount: number
    }> = []

    const todayDay = new Date().getUTCDate()

    for (const site of sites) {
      const window = computePeriodWindow(site.cutoffDay, { monthKey: monthParam })
      let period = await prisma.payrollPeriod.findUnique({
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
                calculatedAt: true,
              },
            },
          },
        })

        const latestSalaryTs = Math.max(
          salaryUpdatedBySite.get(site.id) ?? 0,
          globalRuleUpdatedTs,
        )
        const latestCalcTs = (period?.calculations ?? []).reduce(
          (max, c) => Math.max(max, c.calculatedAt.getTime()),
          0,
        )
        const isStaleSalary = latestSalaryTs > 0 && latestSalaryTs > latestCalcTs

        if (!period?.lockedAt && site._count.users > 0 && (!period || period.calculations.length === 0 || isStaleSalary)) {
          await syncSitePayrollCalculations({
            siteId: site.id,
            monthKey: window.monthKey,
            actorId: user.id,
            actorName: user.name,
            recordAuditLog: false,
          })
          period = await prisma.payrollPeriod.findUnique({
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
                  calculatedAt: true,
                },
              },
            },
          })
        }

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
      const needsActionCount = calcs.filter((c) => c.needsHrAction).length

      const isLocked = Boolean(period?.lockedAt)
      const normalizedCutoff = normalizeCutoffDay(site.cutoffDay)
      const status: 'locked' | 'draft' | 'ongoing' = isLocked
        ? 'locked'
        : normalizedCutoff === 'end_of_month' && todayDay >= 27
          ? 'draft'
          : 'ongoing'

      rows.push({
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
      })
    }

    return NextResponse.json({ sites: rows })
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
    return NextResponse.json({ error: 'Invalid monthKey' }, { status: 400 })
  }
  const monthKey = parsed.data.monthKey ?? null

  try {
    const sites = await prisma.site.findMany({ select: { id: true, code: true } })
    let syncedSites = 0
    let skippedLockedSites = 0

    for (const site of sites) {
      try {
        await syncSitePayrollCalculations({
          siteId: site.id,
          monthKey,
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
