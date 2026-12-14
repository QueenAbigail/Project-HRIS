import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import {
  buildSiteValidationIssues,
  ensureSitePeriod,
  isValidMonthKey,
  normalizeCutoffDay,
  resolveSitePeriodWindow,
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

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ siteId: string }> },
) {
  const { error, user } = await requirePayrollAccess()
  if (error || !user) return error!

  const { siteId } = await context.params
  const monthKey = req.nextUrl.searchParams.get('month')
  if (monthKey && !isValidMonthKey(monthKey)) {
    return NextResponse.json({ error: 'Invalid month parameter' }, { status: 400 })
  }

  try {
    const site = await prisma.site.findUnique({
      where: { id: siteId },
      select: { id: true, name: true, code: true, cutoffDay: true },
    })
    if (!site) {
      return NextResponse.json({ error: 'Site not found' }, { status: 404 })
    }

    const window = await resolveSitePeriodWindow(site.id, site.cutoffDay, { monthKey })
    let period = await ensureSitePeriod(site.id, window)

    if (!period.lockedAt) {
      const synced = await syncSitePayrollCalculations({
        siteId: site.id,
        monthKey: window.monthKey,
        actorId: user.id,
        actorName: user.name,
        recordAuditLog: false,
      })
      period = synced.period
    }

    const [
      calculations,
      sitePositions,
      masterEarnings,
      earningAssignments,
      masterDeductions,
      deductionAssignments,
      bonuses,
      auditLogs,
      issues,
    ] = await Promise.all([
      prisma.payrollCalculation.findMany({
        where: { payrollPeriodId: period.id },
        include: {
          user: {
            select: {
              id: true,
              employeeCode: true,
              name: true,
              position: true,
              positionId: true,
              joinDate: true,
            },
          },
        },
        orderBy: { user: { name: 'asc' } },
      }),
      prisma.user.findMany({
        where: { siteId: site.id, status: 'ACTIVE', positionId: { not: null } },
        select: { positionId: true, position: true, positionRef: { select: { id: true, value: true } } },
        distinct: ['positionId'],
      }),
      prisma.payrollEarning.findMany({
        where: { status: 'active' },
        orderBy: { name: 'asc' },
      }),
      prisma.payrollEarningAssignment.findMany({
        where: { siteId: site.id },
        include: { position: { select: { id: true, value: true } } },
      }),
      prisma.deductionRule.findMany({
        where: { status: 'active' },
        orderBy: { name: 'asc' },
      }),
      prisma.deductionRuleSiteAssignment.findMany({
        where: { siteId: site.id },
      }),
      prisma.payrollBonus.findMany({
        where: { payrollPeriodId: period.id },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.payrollAuditLog.findMany({
        where: {
          siteId: site.id,
          OR: [{ payrollPeriodId: period.id }, { payrollPeriodId: null }],
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      buildSiteValidationIssues(site.id, window, period.notes),
    ])

    const userMap = new Map(calculations.map((c) => [c.userId, c.user]))

    const employees = calculations.map((c) => ({
      id: c.id,
      userId: c.userId,
      employeeCode: c.user.employeeCode,
      name: c.user.name,
      position: c.user.position ?? 'Staff',
      positionId: c.user.positionId,
      joinDate: c.user.joinDate ? c.user.joinDate.toISOString().slice(0, 10) : null,
      source: c.source as 'auto' | 'edited' | 'excel',
      isNewHire: c.isNewHire,
      needsHrAction: c.needsHrAction,
      hrActionNote: c.hrActionNote,
      effectiveDays: c.effectiveDays,
      presentDays: c.presentDays,
      alphaDays: c.alphaDays,
      alphaDeduction: Number(c.alphaDeduction),
      baseSalary: Number(c.baseSalary),
      positionAllowance: Number(c.positionAllowance),
      earningsAmount: Number(c.earningsAmount),
      overtimeEarnings: Number(c.overtimeEarnings),
      bonusAmount: Number(c.bonusAmount),
      fixedOtHours: Number(c.fixedOtHours),
      holidayOtHours: Number(c.holidayOtHours),
      bkoOtHours: Number(c.bkoOtHours),
      totalDeductions: Number(c.totalDeductions),
      grossSalary: Number(c.grossSalary),
      netPay: Number(c.netPay),
      earningsSnapshot: c.earningsSnapshot ?? [],
      deductionsSnapshot: c.deductionsSnapshot ?? { items: [], adjustmentDeduction: 0 },
      overtimeSnapshot: c.overtimeSnapshot ?? {},
    }))

    return NextResponse.json({
      site: {
        id: site.id,
        name: site.name,
        code: site.code,
        cutoffDay: normalizeCutoffDay(site.cutoffDay),
      },
      period: {
        id: period.id,
        monthKey: window.monthKey,
        monthLabel: window.monthLabel,
        cutoffRange: window.cutoffRangeLabel,
        cutoffLabel: window.cutoffLabel,
        cutoffDay: window.cutoffDay,
        prevCutoffDay: window.prevCutoffDay,
        prevEndDateIso: window.prevEndDateIso,
        followPrevCutoff: window.followPrevCutoff,
        status: period.status,
        isLocked: Boolean(period.lockedAt),
        lockedBy: period.lockedBy,
        lockedAt: period.lockedAt ? period.lockedAt.toISOString() : null,
      },
      positions: sitePositions
        .filter((p) => p.positionId)
        .map((p) => ({
          id: p.positionId!,
          name: p.positionRef?.value ?? p.position ?? 'Unknown Position',
        })),
      employees,
      siteRules: {
        masterEarnings: masterEarnings.map((e) => ({
          id: e.id,
          name: e.name,
          calculationType: e.calculationType,
          amount: Number(e.amount),
          isTaxable: e.isTaxable,
        })),
        earningAssignments: earningAssignments.map((a) => ({
          id: a.id,
          earningRuleId: a.earningRuleId,
          positionId: a.positionId,
          positionName: a.position?.value ?? null,
        })),
        masterDeductions: masterDeductions.map((d) => ({
          id: d.id,
          name: d.name,
          type: d.type,
          deductionType: d.deductionType,
          value: Number(d.value),
        })),
        deductionAssignments: deductionAssignments.map((a) => ({
          id: a.id,
          deductionRuleId: a.deductionRuleId,
        })),
      },
      adjustments: bonuses.map((b) => ({
        id: b.id,
        userId: b.userId,
        employeeName: userMap.get(b.userId)?.name ?? 'Karyawan',
        category: (b.notes === 'overtime' || b.notes === 'deduction' ? b.notes : 'bonus') as
          | 'bonus'
          | 'overtime'
          | 'deduction',
        amount: Number(b.amount),
        reason: b.reason,
        createdAt: b.createdAt.toISOString(),
      })),
      issues,
      auditLogs: auditLogs.map((l) => ({
        id: l.id,
        timestamp: l.createdAt.toISOString(),
        actorName: l.actorName ?? 'System',
        action: l.action,
        summary: l.summary,
      })),
    })
  } catch (err) {
    console.error('[v0] Failed to load site payroll details:', err)
    return NextResponse.json({ error: 'Failed to load site payroll details' }, { status: 500 })
  }
}
