import { prisma } from '@/lib/prisma'

export type CutoffOption = '15' | '20' | '25' | 'end_of_month'

export type DataSourceType = 'auto' | 'edited' | 'excel'

export interface PeriodWindow {
  monthKey: string // YYYY-MM
  monthDate: Date // UTC first day of month
  monthLabel: string // e.g. December 2026
  startDate: Date // UTC 00:00:00
  endDate: Date // UTC 23:59:59.999
  startIso: string // YYYY-MM-DD
  endIso: string // YYYY-MM-DD
  cutoffRangeLabel: string // DD/MM/YYYY - DD/MM/YYYY
  cutoffDay: CutoffOption
  cutoffLabel: string
}

export interface SiteValidationIssue {
  id: string
  code:
    | 'SITE_SCHEDULE_GAP'
    | 'MISSING_EMPLOYEE_SCHEDULE'
    | 'MISSING_SALARY_RULE'
    | 'NEW_HIRE_PRORATE'
  severity: 'warning' | 'action_required'
  title: string
  description: string
  affectedCount: number
  affectedEmployees: Array<{ userId: string; name: string; detail?: string }>
  acknowledged: boolean
  acknowledgedBy?: string
  acknowledgedAt?: string
  acknowledgeNote?: string
}

export interface PeriodNotesMeta {
  acknowledgedIssues?: Record<
    string,
    {
      acknowledgedBy: string
      acknowledgedAt: string
      note?: string
    }
  >
}

export function normalizeCutoffDay(raw?: string | null): CutoffOption {
  if (raw === '15' || raw === '20' || raw === '25') return raw
  return 'end_of_month'
}

export function formatCutoffLabel(cutoffDay: CutoffOption): string {
  if (cutoffDay === 'end_of_month') return 'End of Month'
  return `Tanggal ${cutoffDay}`
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function toIsoDate(d: Date): string {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`
}

export function formatIdDate(d: Date): string {
  return `${pad2(d.getUTCDate())}/${pad2(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`
}

export function computePeriodWindow(
  rawCutoffDay: string | null | undefined,
  options?: { monthKey?: string | null; referenceDate?: Date },
): PeriodWindow {
  const cutoffDay = normalizeCutoffDay(rawCutoffDay)
  const ref = options?.referenceDate ?? new Date()

  let targetYear: number
  let targetMonth: number // 0-indexed

  if (options?.monthKey) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(options.monthKey)) {
      throw new Error(`Invalid monthKey: ${options.monthKey}`)
    }
    const [y, m] = options.monthKey.split('-').map(Number)
    if (y < 2000 || y > 2100) {
      throw new Error(`Invalid monthKey: ${options.monthKey}`)
    }
    targetYear = y
    targetMonth = m - 1
  } else {
    targetYear = ref.getUTCFullYear()
    targetMonth = ref.getUTCMonth()
    const refDay = ref.getUTCDate()
    if (cutoffDay !== 'end_of_month' && refDay > Number(cutoffDay)) {
      targetMonth += 1
      if (targetMonth > 11) {
        targetMonth = 0
        targetYear += 1
      }
    }
  }

  let startDate: Date
  let endDate: Date

  if (cutoffDay === 'end_of_month') {
    startDate = new Date(Date.UTC(targetYear, targetMonth, 1, 0, 0, 0, 0))
    const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate()
    endDate = new Date(Date.UTC(targetYear, targetMonth, lastDay, 23, 59, 59, 999))
  } else {
    const cutoffNum = Number(cutoffDay)
    const prevMonth = targetMonth === 0 ? 11 : targetMonth - 1
    const prevYear = targetMonth === 0 ? targetYear - 1 : targetYear
    const daysInPrev = new Date(Date.UTC(prevYear, prevMonth + 1, 0)).getUTCDate()
    const startDay = Math.min(cutoffNum + 1, daysInPrev)
    startDate = new Date(Date.UTC(prevYear, prevMonth, startDay, 0, 0, 0, 0))

    const daysInTarget = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate()
    const endDay = Math.min(cutoffNum, daysInTarget)
    endDate = new Date(Date.UTC(targetYear, targetMonth, endDay, 23, 59, 59, 999))
  }

  const monthDate = new Date(Date.UTC(targetYear, targetMonth, 1, 0, 0, 0, 0))
  const monthKey = `${targetYear}-${pad2(targetMonth + 1)}`
  const monthLabel = monthDate.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })

  return {
    monthKey,
    monthDate,
    monthLabel,
    startDate,
    endDate,
    startIso: toIsoDate(startDate),
    endIso: toIsoDate(endDate),
    cutoffRangeLabel: `${formatIdDate(startDate)} - ${formatIdDate(endDate)}`,
    cutoffDay,
    cutoffLabel: formatCutoffLabel(cutoffDay),
  }
}

export function parsePeriodNotesMeta(notes: string | null | undefined): PeriodNotesMeta {
  if (!notes) return {}
  try {
    const parsed = JSON.parse(notes) as PeriodNotesMeta
    if (parsed && typeof parsed === 'object') return parsed
    return {}
  } catch {
    return {}
  }
}

function parseShiftHours(startTime: string, endTime: string): number {
  const [sh, sm] = startTime.split(':').map(Number)
  const [eh, em] = endTime.split(':').map(Number)
  if (!Number.isFinite(sh) || !Number.isFinite(eh)) return 8
  const startMin = sh * 60 + (Number.isFinite(sm) ? sm : 0)
  let endMin = eh * 60 + (Number.isFinite(em) ? em : 0)
  if (endMin <= startMin) endMin += 24 * 60
  return Math.max(1, Math.round(((endMin - startMin) / 60) * 100) / 100)
}

function isOffShift(shift: { code?: string | null; name?: string | null }): boolean {
  const code = (shift.code ?? '').trim().toUpperCase()
  const name = (shift.name ?? '').trim().toUpperCase()
  return code === 'OFF' || name === 'OFF' || name.includes('LIBUR')
}

function computeTieredOvertime(
  totalHours: number,
  hourlyRate: number,
  tiers: Array<{ hour: number; multiplier: number }>,
): number {
  if (totalHours <= 0 || hourlyRate <= 0) return 0
  const sorted = [...tiers].sort((a, b) => a.hour - b.hour)
  const fallback = [1.5, 2, 2.5, 3]
  let remaining = totalHours
  let amount = 0
  let hourIndex = 1
  while (remaining > 0) {
    const chunk = Math.min(1, remaining)
    const matched = sorted.find((t) => t.hour === hourIndex)
    const multiplier =
      matched?.multiplier ??
      sorted[sorted.length - 1]?.multiplier ??
      fallback[Math.min(hourIndex - 1, fallback.length - 1)]
    amount += chunk * hourlyRate * multiplier
    remaining -= chunk
    hourIndex += 1
  }
  return Math.round(amount)
}

export async function ensureSitePeriod(siteId: string, window: PeriodWindow) {
  return prisma.payrollPeriod.upsert({
    where: { siteId_month: { siteId, month: window.monthDate } },
    create: {
      siteId,
      month: window.monthDate,
      startDate: window.startDate,
      endDate: window.endDate,
      status: 'draft',
    },
    update: {},
  })
}

export async function syncSitePayrollCalculations(options: {
  siteId: string
  monthKey?: string | null
  actorId?: string | null
  actorName?: string | null
  forceOverwriteEdited?: boolean
}) {
  const site = await prisma.site.findUnique({
    where: { id: options.siteId },
    select: { id: true, name: true, code: true, cutoffDay: true },
  })
  if (!site) throw new Error('Site not found')

  const window = computePeriodWindow(site.cutoffDay, { monthKey: options.monthKey })
  const period = await ensureSitePeriod(site.id, window)

  if (period.lockedAt) {
    throw new Error('Periode sudah Finalized & Locked. Sync diblokir untuk mencegah perubahan backdate.')
  }

  const [
    employees,
    schedules,
    attendances,
    leaves,
    bkoAssignments,
    shiftSwaps,
    holidays,
    salaryRules,
    earningAssignments,
    deductionAssignments,
    overtimeRules,
    bonuses,
    existingCalcs,
  ] = await Promise.all([
    prisma.user.findMany({
      where: { siteId: site.id, status: 'ACTIVE' },
      select: {
        id: true,
        employeeCode: true,
        name: true,
        position: true,
        positionId: true,
        joinDate: true,
      },
      orderBy: { name: 'asc' },
    }),
    prisma.schedule.findMany({
      where: {
        employee: { siteId: site.id },
        scheduleDate: { gte: window.startDate, lte: window.endDate },
      },
      include: { shift: { select: { code: true, name: true, startTime: true, endTime: true } } },
    }),
    prisma.attendance.findMany({
      where: {
        user: { siteId: site.id },
        date: { gte: window.startDate, lte: window.endDate },
      },
      select: { userId: true, date: true, status: true, actualCheckIn: true },
    }),
    prisma.leave.findMany({
      where: {
        user: { siteId: site.id },
        status: 'Approved',
        startDate: { lte: window.endDate },
        endDate: { gte: window.startDate },
      },
      select: { userId: true, startDate: true, endDate: true, leaveType: true },
    }),
    prisma.bkoAssignment.findMany({
      where: {
        status: 'Aktif',
        substitute: { siteId: site.id },
        leave: {
          status: 'Approved',
          startDate: { lte: window.endDate },
          endDate: { gte: window.startDate },
        },
      },
      include: {
        leave: { select: { startDate: true, endDate: true, workingDaysCount: true } },
      },
    }),
    prisma.shiftSwap.findMany({
      where: {
        siteId: site.id,
        status: 'Approved',
        swapDate: { gte: window.startDate, lte: window.endDate },
      },
      select: { employeeFromId: true, employeeToId: true, swapDate: true },
    }),
    prisma.payrollNationalHoliday.findMany({
      where: {
        isActive: true,
        date: { gte: window.startDate, lte: window.endDate },
      },
      select: { date: true, name: true },
    }),
    prisma.salaryRule.findMany({
      where: {
        siteId: site.id,
        status: 'active',
        effectiveDate: { lte: window.endDate },
        OR: [{ endDate: null }, { endDate: { gte: window.startDate } }],
      },
      orderBy: { effectiveDate: 'desc' },
    }),
    prisma.payrollEarningAssignment.findMany({
      where: { siteId: site.id },
      include: { earningRule: true },
    }),
    prisma.deductionRuleSiteAssignment.findMany({
      where: { siteId: site.id },
      include: { deductionRule: true },
    }),
    prisma.overtimeRule.findMany({
      where: { status: 'active' },
      orderBy: [{ type: 'asc' }, { hour: 'asc' }],
    }),
    prisma.payrollBonus.findMany({
      where: {
        payrollPeriodId: period.id,
        status: { in: ['approved', 'included_in_payroll'] },
      },
    }),
    prisma.payrollCalculation.findMany({
      where: { payrollPeriodId: period.id },
    }),
  ])

  const holidayMap = new Map<string, string>()
  for (const h of holidays) {
    holidayMap.set(toIsoDate(h.date), h.name)
  }

  const existingMap = new Map(existingCalcs.map((c) => [c.userId, c]))

  // Index schedules per user -> dateIso -> shift info
  const schedByUser = new Map<
    string,
    Map<string, { hours: number; isOff: boolean }>
  >()
  for (const s of schedules) {
    const dateIso = toIsoDate(s.scheduleDate)
    const off = isOffShift(s.shift)
    const hours = off ? 0 : parseShiftHours(s.shiftStart || s.shift.startTime, s.shiftEnd || s.shift.endTime)
    let userMap = schedByUser.get(s.employeeId)
    if (!userMap) {
      userMap = new Map()
      schedByUser.set(s.employeeId, userMap)
    }
    userMap.set(dateIso, { hours, isOff: off })
  }

  // Index attendances per user -> dateIso -> attended? (exclude LEAVE so leave never triggers overtime)
  const attByUser = new Map<string, Set<string>>()
  const attLeaveByUser = new Map<string, Set<string>>()
  for (const a of attendances) {
    const dateIso = toIsoDate(a.date)
    if (a.status === 'LEAVE') {
      let leaveSet = attLeaveByUser.get(a.userId)
      if (!leaveSet) {
        leaveSet = new Set()
        attLeaveByUser.set(a.userId, leaveSet)
      }
      leaveSet.add(dateIso)
      continue
    }
    const isPresent =
      a.status === 'PRESENT' ||
      a.status === 'LATE' ||
      a.actualCheckIn !== null
    if (isPresent) {
      let set = attByUser.get(a.userId)
      if (!set) {
        set = new Set()
        attByUser.set(a.userId, set)
      }
      set.add(dateIso)
    }
  }

  // Index approved leaves per user -> set of covered ISO dates
  const leaveDatesByUser = new Map<string, Set<string>>()
  for (const l of leaves) {
    let set = leaveDatesByUser.get(l.userId)
    if (!set) {
      set = new Set()
      leaveDatesByUser.set(l.userId, set)
    }
    const cur = new Date(Math.max(l.startDate.getTime(), window.startDate.getTime()))
    const max = new Date(Math.min(l.endDate.getTime(), window.endDate.getTime()))
    while (cur <= max) {
      set.add(toIsoDate(cur))
      cur.setUTCDate(cur.getUTCDate() + 1)
    }
  }

  // Index BKO days per substitute user
  const bkoDaysByUser = new Map<string, number>()
  for (const bko of bkoAssignments) {
    const cur = new Date(Math.max(bko.leave.startDate.getTime(), window.startDate.getTime()))
    const max = new Date(Math.min(bko.leave.endDate.getTime(), window.endDate.getTime()))
    let days = 0
    while (cur <= max) {
      days += 1
      cur.setUTCDate(cur.getUTCDate() + 1)
    }
    if (days > 0) {
      bkoDaysByUser.set(bko.substituteId, (bkoDaysByUser.get(bko.substituteId) ?? 0) + days)
    }
  }

  // Index approved shift swaps on holidays
  const swapNotesByUser = new Map<string, string[]>()
  for (const sw of shiftSwaps) {
    const dateIso = toIsoDate(sw.swapDate)
    const holidayName = holidayMap.get(dateIso)
    if (holidayName) {
      const notesTo = swapNotesByUser.get(sw.employeeToId) ?? []
      notesTo.push(`Shift Swap Approved (${dateIso} - ${holidayName})`)
      swapNotesByUser.set(sw.employeeToId, notesTo)
    }
  }

  // Group OT tiers
  const otTiers = {
    fixed: overtimeRules
      .filter((r) => r.type === 'overtime_weekly')
      .map((r) => ({ hour: r.hour, multiplier: Number(r.multiplier) })),
    holiday: overtimeRules
      .filter((r) => r.type === 'national_holiday')
      .map((r) => ({ hour: r.hour, multiplier: Number(r.multiplier) })),
    bko: overtimeRules
      .filter((r) => r.type === 'regular_backup')
      .map((r) => ({ hour: r.hour, multiplier: Number(r.multiplier) })),
  }

  // Group bonuses/adjustments per user
  const bonusesByUser = new Map<
    string,
    { bonusTotal: number; overtimeAdjTotal: number; deductionAdjTotal: number }
  >()
  for (const b of bonuses) {
    const cur = bonusesByUser.get(b.userId) ?? {
      bonusTotal: 0,
      overtimeAdjTotal: 0,
      deductionAdjTotal: 0,
    }
    const amt = Number(b.amount)
    if (b.notes === 'overtime') {
      cur.overtimeAdjTotal += amt
    } else if (b.notes === 'deduction') {
      cur.deductionAdjTotal += Math.abs(amt)
    } else {
      cur.bonusTotal += amt
    }
    bonusesByUser.set(b.userId, cur)
  }

  const todayIso = toIsoDate(new Date())
  let syncedCount = 0
  let skippedProtectedCount = 0
  const pendingUpserts: Array<{
    userId: string
    payload: {
      effectiveDays: number
      presentDays: number
      alphaDays: number
      alphaDeduction: number
      baseSalary: number
      positionAllowance: number
      earningsAmount: number
      overtimeEarnings: number
      bonusAmount: number
      totalDeductions: number
      grossSalary: number
      netPay: number
      earningsSnapshot: Array<{
        ruleId: string
        name: string
        calculationType: string
        unitAmount: number
        calculatedAmount: number
      }>
      deductionsSnapshot: {
        items: Array<{
          ruleId: string
          name: string
          type: string
          deductionType: string
          value: number
          calculatedAmount: number
        }>
        adjustmentDeduction: number
      }
      overtimeSnapshot: {
        hourlyRate: number
        fixedOtHours: number
        fixedOtAmount: number
        holidayOtHours: number
        holidayOtAmount: number
        bkoOtHours: number
        bkoOtAmount: number
        adjustmentOvertime: number
      }
      source: string
      isNewHire: boolean
      needsHrAction: boolean
      hrActionNote: string | null
      calculatedAt: Date
    }
  }> = []

  for (const emp of employees) {
    const existing = existingMap.get(emp.id)
    if (
      existing &&
      !options.forceOverwriteEdited &&
      (existing.source === 'edited' || existing.source === 'excel')
    ) {
      skippedProtectedCount += 1
      continue
    }

    const userSched = schedByUser.get(emp.id)
    const userAtt = attByUser.get(emp.id) ?? new Set<string>()
    const userAttLeaves = attLeaveByUser.get(emp.id) ?? new Set<string>()
    const userLeaves = leaveDatesByUser.get(emp.id) ?? new Set<string>()

    const workDays = Array.from(userSched?.entries() ?? []).filter(([, v]) => !v.isOff)
    const hasSchedule = workDays.length > 0
    const effectiveDays = hasSchedule ? workDays.length : 0

    let presentDays = 0
    let alphaDays = 0
    let fixedOtHours = 0
    let holidayOtHours = 0

    if (hasSchedule) {
      for (const [dateIso, sched] of workDays) {
        const isAttended = userAtt.has(dateIso)
        const isApprovedLeave = userLeaves.has(dateIso) || userAttLeaves.has(dateIso)
        const isHoliday = holidayMap.has(dateIso)

        if (isAttended || isApprovedLeave) {
          presentDays += 1
          if (isAttended) {
            if (isHoliday) {
              // OT National Holiday replaces Fixed OT on the same slot (no double counting)
              holidayOtHours += sched.hours
            } else if (sched.hours >= 12) {
              fixedOtHours += 4
            }
          }
        } else if (dateIso <= todayIso) {
          alphaDays += 1
        }
      }
    } else {
      // Safety net: no schedule -> count attendance + leave days without deducting Alpha
      const combined = new Set([...userAtt, ...userAttLeaves, ...userLeaves])
      presentDays = combined.size
    }

    const bkoDays = bkoDaysByUser.get(emp.id) ?? 0
    const bkoOtHours = bkoDays * 8

    // Match SalaryRule by positionId
    const matchedSalaryRule = emp.positionId
      ? salaryRules.find((r) => r.positionId === emp.positionId)
      : undefined
    const fullBaseSalary = matchedSalaryRule ? Number(matchedSalaryRule.baseSalary) : 0
    const positionAllowance = matchedSalaryRule ? Number(matchedSalaryRule.positionAllowance) : 0

    // New Hire Prorate detection (joinDate inside cutoff range)
    const isNewHire = Boolean(
      emp.joinDate &&
        emp.joinDate >= window.startDate &&
        emp.joinDate <= window.endDate,
    )

    const baseSalary =
      isNewHire && effectiveDays > 0
        ? Math.round((fullBaseSalary * Math.min(presentDays, effectiveDays)) / effectiveDays)
        : fullBaseSalary

    const alphaDeduction =
      !isNewHire && hasSchedule && effectiveDays > 0 && alphaDays > 0 && fullBaseSalary > 0
        ? Math.round((fullBaseSalary / effectiveDays) * alphaDays)
        : 0

    const hourlyRate = fullBaseSalary > 0 ? Math.round(fullBaseSalary / 173) : 0
    const fixedOtAmount = computeTieredOvertime(
      fixedOtHours,
      hourlyRate,
      otTiers.fixed.length > 0 ? otTiers.fixed : otTiers.bko,
    )
    const holidayOtAmount = computeTieredOvertime(holidayOtHours, hourlyRate, otTiers.holiday)
    const bkoOtAmount = computeTieredOvertime(bkoOtHours, hourlyRate, otTiers.bko)

    const empBonuses = bonusesByUser.get(emp.id) ?? {
      bonusTotal: 0,
      overtimeAdjTotal: 0,
      deductionAdjTotal: 0,
    }

    const overtimeEarnings =
      fixedOtAmount + holidayOtAmount + bkoOtAmount + empBonuses.overtimeAdjTotal

    // Site Earning Assignments
    const applicableEarnings = earningAssignments.filter(
      (ea) =>
        ea.earningRule.status === 'active' &&
        ea.earningRule.effectiveFrom <= window.endDate &&
        (!ea.earningRule.effectiveTo || ea.earningRule.effectiveTo >= window.startDate) &&
        (ea.positionId === null || ea.positionId === emp.positionId),
    )
    const earningsItems = applicableEarnings.map((ea) => {
      const unitAmount = Number(ea.earningRule.amount)
      const calcAmount =
        ea.earningRule.calculationType === 'fixed_monthly'
          ? unitAmount
          : unitAmount * presentDays
      return {
        ruleId: ea.earningRule.id,
        name: ea.earningRule.name,
        calculationType: ea.earningRule.calculationType,
        unitAmount,
        calculatedAmount: Math.round(calcAmount),
      }
    })
    const earningsAmount = earningsItems.reduce((sum, x) => sum + x.calculatedAmount, 0)

    // Site Deduction Assignments (percentage uses Base Salary only!)
    const applicableDeductions = deductionAssignments.filter(
      (da) => da.deductionRule.status === 'active',
    )
    const deductionItems = applicableDeductions.map((da) => {
      const val = Number(da.deductionRule.value)
      const calcAmount =
        da.deductionRule.deductionType === 'percentage'
          ? Math.round((baseSalary * val) / 100)
          : Math.round(val)
      return {
        ruleId: da.deductionRule.id,
        name: da.deductionRule.name,
        type: da.deductionRule.type,
        deductionType: da.deductionRule.deductionType,
        value: val,
        calculatedAmount: calcAmount,
      }
    })
    const rulesDeductionTotal = deductionItems.reduce((sum, x) => sum + x.calculatedAmount, 0)
    const totalDeductions = rulesDeductionTotal + empBonuses.deductionAdjTotal

    const grossSalary =
      baseSalary + positionAllowance + earningsAmount + overtimeEarnings + empBonuses.bonusTotal
    const netPay = Math.max(0, grossSalary - alphaDeduction - totalDeductions)

    const needsHrAction = !hasSchedule || !matchedSalaryRule || isNewHire
    const actionNotes: string[] = []
    if (!hasSchedule) actionNotes.push('Belum ada schedule di periode ini')
    if (!matchedSalaryRule) actionNotes.push('Belum ada Position/Base Salary rule')
    if (isNewHire) actionNotes.push('New Hire Prorate — konfirmasi HR')
    if (swapNotesByUser.has(emp.id)) actionNotes.push(...(swapNotesByUser.get(emp.id) ?? []))

    const payload = {
      effectiveDays,
      presentDays,
      alphaDays,
      alphaDeduction,
      baseSalary,
      positionAllowance,
      earningsAmount,
      overtimeEarnings,
      bonusAmount: empBonuses.bonusTotal,
      fixedOtHours,
      holidayOtHours,
      bkoOtHours,
      totalDeductions,
      grossSalary,
      netPay,
      earningsSnapshot: earningsItems,
      deductionsSnapshot: {
        items: deductionItems,
        adjustmentDeduction: empBonuses.deductionAdjTotal,
      },
      overtimeSnapshot: {
        hourlyRate,
        fixedOtHours,
        fixedOtAmount,
        holidayOtHours,
        holidayOtAmount,
        bkoOtHours,
        bkoOtAmount,
        adjustmentOvertime: empBonuses.overtimeAdjTotal,
      },
      source: 'auto',
      isNewHire,
      needsHrAction,
      hrActionNote: actionNotes.length > 0 ? actionNotes.join(' • ') : null,
      calculatedAt: new Date(),
    }

    pendingUpserts.push({ userId: emp.id, payload })
    syncedCount += 1
  }

  await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT id FROM payroll_periods WHERE id = ${period.id} FOR UPDATE`

      const claimed = await tx.payrollPeriod.updateMany({
        where: { id: period.id, lockedAt: null },
        data: { updatedAt: new Date() },
      })
      if (claimed.count === 0) {
        throw new Error('Periode sudah Finalized & Locked. Sync diblokir untuk mencegah perubahan backdate.')
      }

      const activeUserIds = employees.map((e) => e.id)
      await tx.payrollCalculation.deleteMany({
        where: {
          payrollPeriodId: period.id,
          source: 'auto',
          userId: { notIn: activeUserIds },
        },
      })

      let txSyncedCount = 0
      let txSkippedProtectedCount = skippedProtectedCount

      for (const item of pendingUpserts) {
        if (!options.forceOverwriteEdited) {
          const current = await tx.payrollCalculation.findUnique({
            where: { userId_payrollPeriodId: { userId: item.userId, payrollPeriodId: period.id } },
            select: { source: true },
          })
          if (current && (current.source === 'edited' || current.source === 'excel')) {
            txSkippedProtectedCount += 1
            continue
          }
        }
        await tx.payrollCalculation.upsert({
          where: { userId_payrollPeriodId: { userId: item.userId, payrollPeriodId: period.id } },
          create: {
            userId: item.userId,
            payrollPeriodId: period.id,
            ...item.payload,
          },
          update: item.payload,
        })
        txSyncedCount += 1
      }

      syncedCount = txSyncedCount
      skippedProtectedCount = txSkippedProtectedCount

      await tx.payrollAuditLog.create({
        data: {
          payrollPeriodId: period.id,
          siteId: site.id,
          actorId: options.actorId ?? null,
          actorName: options.actorName ?? 'System',
          action: 'SYNC_AUTO',
          summary: `Sync App ${site.code} (${window.monthLabel}): ${txSyncedCount} karyawan dihitung ulang${txSkippedProtectedCount > 0 ? `, ${txSkippedProtectedCount} baris Edited/Excel dipertahankan` : ''}.`,
          details: { syncedCount: txSyncedCount, skippedProtectedCount: txSkippedProtectedCount, monthKey: window.monthKey },
        },
      })
    },
    { timeout: 30000 },
  )

  return { period, window, syncedCount, skippedProtectedCount }
}

export async function buildSiteValidationIssues(
  siteId: string,
  window: PeriodWindow,
  periodNotes: string | null | undefined,
): Promise<SiteValidationIssue[]> {
  const [employees, schedules, attendances, salaryRules, calculations] = await Promise.all([
    prisma.user.findMany({
      where: { siteId, status: 'ACTIVE' },
      select: { id: true, name: true, positionId: true, joinDate: true },
      orderBy: { name: 'asc' },
    }),
    prisma.schedule.findMany({
      where: {
        employee: { siteId },
        scheduleDate: { gte: window.startDate, lte: window.endDate },
      },
      select: { employeeId: true, scheduleDate: true, shift: { select: { code: true, name: true } } },
    }),
    prisma.attendance.findMany({
      where: {
        user: { siteId },
        date: { gte: window.startDate, lte: window.endDate },
      },
      select: { date: true },
    }),
    prisma.salaryRule.findMany({
      where: {
        siteId,
        status: 'active',
        effectiveDate: { lte: window.endDate },
        OR: [{ endDate: null }, { endDate: { gte: window.startDate } }],
      },
      select: { positionId: true },
    }),
    prisma.payrollCalculation.findMany({
      where: {
        payrollPeriod: { siteId, month: window.monthDate },
      },
      select: { userId: true, source: true, baseSalary: true },
    }),
  ])

  const meta = parsePeriodNotesMeta(periodNotes)
  const ackMap = meta.acknowledgedIssues ?? {}
  const issues: SiteValidationIssue[] = []

  // 1. Site-wide / Partial Schedule Date Coverage Gap
  const scheduledDateSet = new Set(schedules.map((s) => toIsoDate(s.scheduleDate)))
  const attDateCounts = new Map<string, number>()
  for (const a of attendances) {
    const iso = toIsoDate(a.date)
    attDateCounts.set(iso, (attDateCounts.get(iso) ?? 0) + 1)
  }

  const missingDates: string[] = []
  let attOnMissingDates = 0
  const cur = new Date(window.startDate)
  while (cur <= window.endDate) {
    const iso = toIsoDate(cur)
    if (!scheduledDateSet.has(iso)) {
      missingDates.push(iso)
      attOnMissingDates += attDateCounts.get(iso) ?? 0
    }
    cur.setUTCDate(cur.getUTCDate() + 1)
  }

  if (missingDates.length > 0) {
    const firstMissing = missingDates[0]
    const lastMissing = missingDates[missingDates.length - 1]
    const ack = ackMap['SITE_SCHEDULE_GAP']
    issues.push({
      id: 'SITE_SCHEDULE_GAP',
      code: 'SITE_SCHEDULE_GAP',
      severity: 'warning',
      title: `Jadwal Site Belum Lengkap (${missingDates.length} hari kosong)`,
      description:
        missingDates.length === 1
          ? `Tanggal ${firstMissing} belum memiliki schedule (${attOnMissingDates} absensi tercatat).`
          : `Rentang ${firstMissing} s/d ${lastMissing} (${missingDates.length} hari) belum memiliki data schedule (${attOnMissingDates} absensi tercatat di hari kosong).`,
      affectedCount: missingDates.length,
      affectedEmployees: [],
      acknowledged: Boolean(ack),
      acknowledgedBy: ack?.acknowledgedBy,
      acknowledgedAt: ack?.acknowledgedAt,
      acknowledgeNote: ack?.note,
    })
  }

  // 2. Per-employee missing schedule
  const schedCountByEmp = new Map<string, number>()
  for (const s of schedules) {
    if (!isOffShift(s.shift)) {
      schedCountByEmp.set(s.employeeId, (schedCountByEmp.get(s.employeeId) ?? 0) + 1)
    }
  }
  const noSchedEmployees = employees.filter((e) => (schedCountByEmp.get(e.id) ?? 0) === 0)
  if (noSchedEmployees.length > 0) {
    const ack = ackMap['MISSING_EMPLOYEE_SCHEDULE']
    issues.push({
      id: 'MISSING_EMPLOYEE_SCHEDULE',
      code: 'MISSING_EMPLOYEE_SCHEDULE',
      severity: 'warning',
      title: `${noSchedEmployees.length} Karyawan Belum Punya Schedule`,
      description:
        'Tidak dipotong Alpha otomatis (safety net). Lengkapi schedule lalu Sync App, atau edit manual sebelum Finalize.',
      affectedCount: noSchedEmployees.length,
      affectedEmployees: noSchedEmployees.map((e) => ({
        userId: e.id,
        name: e.name,
        detail: '0 hari terjadwal',
      })),
      acknowledged: Boolean(ack),
      acknowledgedBy: ack?.acknowledgedBy,
      acknowledgedAt: ack?.acknowledgedAt,
      acknowledgeNote: ack?.note,
    })
  }

  // 3. Missing Salary Rule (and not manually edited with >0 baseSalary)
  const salaryPosSet = new Set(salaryRules.map((r) => r.positionId))
  const calcMap = new Map(calculations.map((c) => [c.userId, c]))
  const noSalaryEmployees = employees.filter((e) => {
    const calc = calcMap.get(e.id)
    if (calc && calc.source !== 'auto' && Number(calc.baseSalary) > 0) return false
    return !e.positionId || !salaryPosSet.has(e.positionId)
  })
  if (noSalaryEmployees.length > 0) {
    const ack = ackMap['MISSING_SALARY_RULE']
    issues.push({
      id: 'MISSING_SALARY_RULE',
      code: 'MISSING_SALARY_RULE',
      severity: 'action_required',
      title: `${noSalaryEmployees.length} Karyawan Belum Ada Base / Position Salary`,
      description:
        'Aturan gaji pokok di Manage Salary belum diisi untuk jabatan/site ini. Isi di Manage Salary lalu Sync App, atau Edit manual per karyawan.',
      affectedCount: noSalaryEmployees.length,
      affectedEmployees: noSalaryEmployees.map((e) => ({
        userId: e.id,
        name: e.name,
        detail: 'Base Salary Rp 0',
      })),
      acknowledged: Boolean(ack),
      acknowledgedBy: ack?.acknowledgedBy,
      acknowledgedAt: ack?.acknowledgedAt,
      acknowledgeNote: ack?.note,
    })
  }

  // 4. New Hire Prorate
  const newHires = employees.filter(
    (e) => e.joinDate && e.joinDate >= window.startDate && e.joinDate <= window.endDate,
  )
  if (newHires.length > 0) {
    const ack = ackMap['NEW_HIRE_PRORATE']
    issues.push({
      id: 'NEW_HIRE_PRORATE',
      code: 'NEW_HIRE_PRORATE',
      severity: 'action_required',
      title: `${newHires.length} Karyawan Baru (New Hire Prorate)`,
      description:
        'Tanggal bergabung berada di dalam periode cut-off. Pastikan nominal prorate sudah sesuai sebelum Finalize & Lock.',
      affectedCount: newHires.length,
      affectedEmployees: newHires.map((e) => ({
        userId: e.id,
        name: e.name,
        detail: e.joinDate ? `Join ${toIsoDate(e.joinDate)}` : undefined,
      })),
      acknowledged: Boolean(ack),
      acknowledgedBy: ack?.acknowledgedBy,
      acknowledgedAt: ack?.acknowledgedAt,
      acknowledgeNote: ack?.note,
    })
  }

  return issues
}
