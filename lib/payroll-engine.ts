import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import {
  addUtcDays,
  diffUtcDaysInclusive,
  formatCutoffLabel,
  formatCutoffRange,
  isValidCutoffOption,
  normalizeCutoffDay,
  resolveCutoffMonthDates,
  type CutoffOption,
} from '@/lib/payroll-cutoff'

export { formatCutoffLabel, normalizeCutoffDay }
export type { CutoffOption }

export function isValidMonthKey(val: string): boolean {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(val)) return false
  const year = Number(val.slice(0, 4))
  return year >= 2000 && year <= 2100
}

export type DataSourceType = 'auto' | 'edited' | 'excel'

export interface CutoffTransitionMeta {
  fromCutoffDay: CutoffOption
  toCutoffDay: CutoffOption
  prevEndDateIso: string
  startIso: string
  endIso: string
  totalDays: number
}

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
  prevCutoffDay: CutoffOption
  prevEndDateIso: string | null
  followPrevCutoff: boolean
  cutoffTransition?: CutoffTransitionMeta
}

export interface SiteValidationIssue {
  id: string
  code:
    | 'CUTOFF_TRANSITION'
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
  cutoffDay?: CutoffOption
  followPrevCutoff?: boolean
  lastSyncedAt?: string
  acknowledgedIssues?: Record<
    string,
    {
      acknowledgedBy: string
      acknowledgedAt: string
      note?: string
    }
  >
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
  const { cutoffDay, targetYear, targetMonth, startDate, endDate } = resolveCutoffMonthDates(
    rawCutoffDay,
    options,
  )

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
    cutoffRangeLabel: formatCutoffRange(startDate, endDate),
    cutoffDay,
    cutoffLabel: formatCutoffLabel(cutoffDay),
    prevCutoffDay: cutoffDay,
    prevEndDateIso: null,
    followPrevCutoff: true,
  }
}

export function inferPeriodCutoffDay(
  period: { month: Date; endDate: Date; notes?: string | null },
  fallbackCutoff: CutoffOption,
): CutoffOption {
  const meta = parsePeriodNotesMeta(period.notes)
  if (meta.cutoffDay && isValidCutoffOption(meta.cutoffDay)) {
    return meta.cutoffDay
  }
  const monthKey = `${period.month.getUTCFullYear()}-${pad2(period.month.getUTCMonth() + 1)}`
  const fallbackWin = computePeriodWindow(fallbackCutoff, { monthKey })
  if (toIsoDate(period.endDate) === fallbackWin.endIso) {
    return fallbackCutoff
  }
  const y = period.month.getUTCFullYear()
  const m = period.month.getUTCMonth()
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  if (period.endDate.getUTCFullYear() === y && period.endDate.getUTCMonth() === m) {
    const day = period.endDate.getUTCDate()
    if (day >= lastDay) return 'end_of_month'
    const strDay = String(day)
    if (isValidCutoffOption(strDay)) return strDay
  }
  return fallbackCutoff
}

export async function resolveSitePeriodWindow(
  siteId: string,
  rawSiteCutoffDay: string | null | undefined,
  options?: {
    monthKey?: string | null
    referenceDate?: Date
    db?: Prisma.TransactionClient | typeof prisma
    overrideCutoffDay?: CutoffOption
    overrideFollowPrev?: boolean
  },
): Promise<PeriodWindow> {
  const db = options?.db ?? prisma
  const siteFallbackCutoff = normalizeCutoffDay(rawSiteCutoffDay)

  let targetMonthKey = options?.monthKey ?? null
  if (!targetMonthKey) {
    const latestPeriod = await db.payrollPeriod.findFirst({
      where: { siteId },
      orderBy: { month: 'desc' },
      select: { month: true, endDate: true, notes: true },
    })
    const refCutoff = latestPeriod
      ? inferPeriodCutoffDay(latestPeriod, siteFallbackCutoff)
      : siteFallbackCutoff
    targetMonthKey = computePeriodWindow(refCutoff, {
      referenceDate: options?.referenceDate,
    }).monthKey
  }

  const [ty, tm] = targetMonthKey.split('-').map(Number)
  const targetMonthDate = new Date(Date.UTC(ty, tm - 1, 1, 0, 0, 0, 0))
  const expectedPrevMonthDate = new Date(Date.UTC(ty, tm - 2, 1, 0, 0, 0, 0))

  const [currentPeriod, prevPeriod] = await Promise.all([
    db.payrollPeriod.findUnique({
      where: { siteId_month: { siteId, month: targetMonthDate } },
      select: { id: true, month: true, startDate: true, endDate: true, notes: true, lockedAt: true },
    }),
    db.payrollPeriod.findFirst({
      where: { siteId, month: { lt: targetMonthDate } },
      orderBy: { month: 'desc' },
      select: { id: true, month: true, startDate: true, endDate: true, notes: true, lockedAt: true },
    }),
  ])

  const prevCutoffDay = prevPeriod
    ? inferPeriodCutoffDay(prevPeriod, siteFallbackCutoff)
    : siteFallbackCutoff

  const currentMeta = parsePeriodNotesMeta(currentPeriod?.notes)
  let followPrevCutoff: boolean
  let effectiveCutoffDay: CutoffOption

  if (options?.overrideFollowPrev !== undefined || options?.overrideCutoffDay !== undefined) {
    followPrevCutoff = options.overrideFollowPrev ?? false
    effectiveCutoffDay = followPrevCutoff
      ? prevCutoffDay
      : options.overrideCutoffDay ?? prevCutoffDay
  } else if (
    currentPeriod &&
    currentMeta.followPrevCutoff === false &&
    currentMeta.cutoffDay &&
    isValidCutoffOption(currentMeta.cutoffDay)
  ) {
    followPrevCutoff = false
    effectiveCutoffDay = currentMeta.cutoffDay
  } else if (currentPeriod?.lockedAt) {
    followPrevCutoff = currentMeta.followPrevCutoff ?? true
    effectiveCutoffDay = inferPeriodCutoffDay(currentPeriod, prevCutoffDay)
  } else {
    followPrevCutoff = true
    effectiveCutoffDay = prevCutoffDay
  }

  const baseWin = computePeriodWindow(effectiveCutoffDay, { monthKey: targetMonthKey })

  const isConsecutivePrev =
    Boolean(prevPeriod) && prevPeriod!.month.getTime() === expectedPrevMonthDate.getTime()
  const prevEndDateIso = isConsecutivePrev && prevPeriod ? toIsoDate(prevPeriod.endDate) : null

  let startDate = baseWin.startDate
  let endDate = baseWin.endDate
  let cutoffTransition: CutoffTransitionMeta | undefined

  if (currentPeriod?.lockedAt && !options?.overrideCutoffDay) {
    startDate = new Date(
      Date.UTC(
        currentPeriod.startDate.getUTCFullYear(),
        currentPeriod.startDate.getUTCMonth(),
        currentPeriod.startDate.getUTCDate(),
        0,
        0,
        0,
        0,
      ),
    )
    endDate = new Date(
      Date.UTC(
        currentPeriod.endDate.getUTCFullYear(),
        currentPeriod.endDate.getUTCMonth(),
        currentPeriod.endDate.getUTCDate(),
        23,
        59,
        59,
        999,
      ),
    )
    if (prevEndDateIso && toIsoDate(startDate) !== baseWin.startIso) {
      cutoffTransition = {
        fromCutoffDay: prevCutoffDay,
        toCutoffDay: effectiveCutoffDay,
        prevEndDateIso,
        startIso: toIsoDate(startDate),
        endIso: toIsoDate(endDate),
        totalDays: diffUtcDaysInclusive(startDate, endDate),
      }
    }
  } else if (isConsecutivePrev && prevPeriod && prevEndDateIso) {
    const stitchedStart = addUtcDays(prevPeriod.endDate, 1)
    if (stitchedStart.getTime() <= endDate.getTime()) {
      startDate = stitchedStart
      if (toIsoDate(stitchedStart) !== baseWin.startIso) {
        cutoffTransition = {
          fromCutoffDay: prevCutoffDay,
          toCutoffDay: effectiveCutoffDay,
          prevEndDateIso,
          startIso: toIsoDate(stitchedStart),
          endIso: toIsoDate(endDate),
          totalDays: diffUtcDaysInclusive(stitchedStart, endDate),
        }
      }
    }
  }

  return {
    ...baseWin,
    startDate,
    endDate,
    startIso: toIsoDate(startDate),
    endIso: toIsoDate(endDate),
    cutoffRangeLabel: formatCutoffRange(startDate, endDate),
    cutoffDay: effectiveCutoffDay,
    cutoffLabel: formatCutoffLabel(effectiveCutoffDay),
    prevCutoffDay,
    prevEndDateIso,
    followPrevCutoff,
    cutoffTransition,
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

function parseClockMinutes(timeStr: string): number | null {
  const parts = timeStr.trim().split(':')
  if (parts.length < 2) return null
  const h = Number(parts[0])
  const m = Number(parts[1])
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null
  return h * 60 + m
}

function parseShiftSpan(
  startTime: string,
  endTime: string,
): { hours: number; startMin: number; endMin: number; crossesMidnight: boolean } {
  const startMin = parseClockMinutes(startTime)
  const rawEndMin = parseClockMinutes(endTime)
  if (startMin === null || rawEndMin === null) {
    return { hours: 8, startMin: 8 * 60, endMin: 16 * 60, crossesMidnight: false }
  }
  const crossesMidnight = rawEndMin <= startMin
  const endMin = crossesMidnight ? rawEndMin + 24 * 60 : rawEndMin
  const hours = Math.max(1, Math.round(((endMin - startMin) / 60) * 100) / 100)
  return { hours, startMin, endMin, crossesMidnight }
}

function getSiteTzOffsetHours(timezone?: string | null): number {
  const tz = (timezone ?? 'WIB').trim().toUpperCase()
  if (tz === 'WITA') return 8
  if (tz === 'WIT') return 9
  return 7
}

function hasShiftEnded(
  dateIso: string,
  endMin: number,
  tzOffsetHours: number,
  nowMs: number,
): boolean {
  const [y, m, d] = dateIso.split('-').map(Number)
  const utcMidnightMs = Date.UTC(y, m - 1, d, 0, 0, 0, 0)
  const shiftEndUtcMs = utcMidnightMs + endMin * 60_000 - tzOffsetHours * 3_600_000
  return shiftEndUtcMs <= nowMs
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

export async function ensureSitePeriod(
  siteId: string,
  window: PeriodWindow,
  db: Prisma.TransactionClient | typeof prisma = prisma,
) {
  return db.payrollPeriod.upsert({
    where: { siteId_month: { siteId, month: window.monthDate } },
    create: {
      siteId,
      month: window.monthDate,
      startDate: window.startDate,
      endDate: window.endDate,
      status: 'draft',
      notes: JSON.stringify({
        cutoffDay: window.cutoffDay,
        followPrevCutoff: window.followPrevCutoff,
      } satisfies PeriodNotesMeta),
    },
    update: {},
  })
}

export interface ExternalSyncInputs {
  employees: Array<{
    id: string
    employeeCode: string | null
    name: string
    position: string | null
    positionId: string | null
    joinDate: Date | null
  }>
  schedules: Array<{
    employeeId: string
    scheduleDate: Date
    shiftStart: string | null
    shiftEnd: string | null
    shift: { code: string | null; name: string | null; startTime: string; endTime: string }
  }>
  attendances: Array<{
    userId: string
    date: Date
    status: string
    actualCheckIn: Date | null
    actualCheckOut: Date | null
  }>
  leaves: Array<{
    userId: string
    startDate: Date
    endDate: Date
    leaveType: string
  }>
  bkoAssignments: Array<{
    substituteId: string
    leave: { startDate: Date; endDate: Date; workingDaysCount: number }
  }>
  shiftSwaps: Array<{
    employeeFromId: string
    employeeToId: string
    swapDate: Date
  }>
  holidays: Array<{ date: Date; name: string }>
  salaryBase: { minimumWage: Prisma.Decimal | number } | null
  salaryRules: Array<{
    positionId: string
    salaryBaseId: string | null
    minimumWage: Prisma.Decimal | number
    baseSalary: Prisma.Decimal | number
    positionAllowance: Prisma.Decimal | number
  }>
  overtimeRules: Array<{
    type: string
    hour: number
    multiplier: Prisma.Decimal | number
  }>
}

export async function loadExternalSyncInputs(
  siteId: string,
  window: Pick<PeriodWindow, 'startDate' | 'endDate'>,
  db: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<ExternalSyncInputs> {
  const [
    employees,
    schedules,
    attendances,
    leaves,
    bkoAssignments,
    shiftSwaps,
    holidays,
    salaryBase,
    salaryRules,
    overtimeRules,
  ] = await Promise.all([
    db.user.findMany({
      where: { siteId, status: 'ACTIVE' },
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
    db.schedule.findMany({
      where: {
        employee: { siteId },
        scheduleDate: { gte: window.startDate, lte: window.endDate },
      },
      select: {
        employeeId: true,
        scheduleDate: true,
        shiftStart: true,
        shiftEnd: true,
        shift: { select: { code: true, name: true, startTime: true, endTime: true } },
      },
    }),
    db.attendance.findMany({
      where: {
        user: { siteId },
        date: { gte: window.startDate, lte: window.endDate },
      },
      select: { userId: true, date: true, status: true, actualCheckIn: true, actualCheckOut: true },
    }),
    db.leave.findMany({
      where: {
        user: { siteId },
        status: 'Approved',
        startDate: { lte: window.endDate },
        endDate: { gte: window.startDate },
      },
      select: { userId: true, startDate: true, endDate: true, leaveType: true },
    }),
    db.bkoAssignment.findMany({
      where: {
        status: 'Aktif',
        substitute: { siteId },
        leave: {
          status: 'Approved',
          startDate: { lte: window.endDate },
          endDate: { gte: window.startDate },
        },
      },
      select: {
        substituteId: true,
        leave: { select: { startDate: true, endDate: true, workingDaysCount: true } },
      },
    }),
    db.shiftSwap.findMany({
      where: {
        siteId,
        status: 'Approved',
        swapDate: { gte: window.startDate, lte: window.endDate },
      },
      select: { employeeFromId: true, employeeToId: true, swapDate: true },
    }),
    db.payrollNationalHoliday.findMany({
      where: {
        isActive: true,
        date: { gte: window.startDate, lte: window.endDate },
      },
      select: { date: true, name: true },
    }),
    db.salaryBase.findFirst({
      where: {
        siteId,
        effectiveDate: { lte: window.endDate },
      },
      orderBy: { effectiveDate: 'desc' },
      select: { minimumWage: true },
    }),
    db.salaryRule.findMany({
      where: {
        siteId,
        status: 'active',
        effectiveDate: { lte: window.endDate },
        OR: [{ endDate: null }, { endDate: { gte: window.startDate } }],
      },
      select: {
        positionId: true,
        salaryBaseId: true,
        minimumWage: true,
        baseSalary: true,
        positionAllowance: true,
      },
      orderBy: { effectiveDate: 'desc' },
    }),
    db.overtimeRule.findMany({
      where: { status: 'active' },
      select: { type: true, hour: true, multiplier: true },
      orderBy: [{ type: 'asc' }, { hour: 'asc' }],
    }),
  ])

  return {
    employees,
    schedules,
    attendances,
    leaves,
    bkoAssignments,
    shiftSwaps,
    holidays,
    salaryBase,
    salaryRules,
    overtimeRules,
  }
}

export async function syncSitePayrollCalculations(options: {
  siteId: string
  monthKey?: string | null
  actorId?: string | null
  actorName?: string | null
  forceOverwriteEdited?: boolean
  recordAuditLog?: boolean
  tx?: Prisma.TransactionClient
  preloadedExternal?: ExternalSyncInputs
  preloadedSite?: {
    id: string
    name: string
    code: string
    cutoffDay: string | null
    timezone: string | null
  }
  preloadedWindow?: PeriodWindow
  skipSiteLock?: boolean
}) {
  const computeAndPrepare = async (
    readDb: Prisma.TransactionClient | typeof prisma,
    site: {
      id: string
      name: string
      code: string
      cutoffDay: string | null
      timezone: string | null
    },
    window: PeriodWindow,
    periodId: string,
  ) => {
    const tzOffsetHours = getSiteTzOffsetHours(site.timezone)
    const nowMs = Date.now()

    const [
      external,
      earningAssignments,
      deductionAssignments,
      bonuses,
      existingCalcs,
    ] = await Promise.all([
      options.preloadedExternal
        ? Promise.resolve(options.preloadedExternal)
        : loadExternalSyncInputs(site.id, window, readDb),
      readDb.payrollEarningAssignment.findMany({
        where: { siteId: site.id },
        include: { earningRule: true },
      }),
      readDb.deductionRuleSiteAssignment.findMany({
        where: { siteId: site.id },
        include: { deductionRule: true },
      }),
      readDb.payrollBonus.findMany({
        where: {
          payrollPeriodId: periodId,
          status: { in: ['approved', 'included_in_payroll'] },
        },
      }),
      readDb.payrollCalculation.findMany({
        where: { payrollPeriodId: periodId },
      }),
    ])

    const {
      employees,
      schedules,
      attendances,
      leaves,
      bkoAssignments,
      shiftSwaps,
      holidays,
      salaryBase,
      salaryRules,
      overtimeRules,
    } = external

  const holidayMap = new Map<string, string>()
  for (const h of holidays) {
    holidayMap.set(toIsoDate(h.date), h.name)
  }

  const existingMap = new Map(existingCalcs.map((c) => [c.userId, c]))

  // Index schedules per user -> dateIso -> shift info
  const schedByUser = new Map<
    string,
    Map<string, { hours: number; endMin: number; isOff: boolean }>
  >()
  for (const s of schedules) {
    const dateIso = toIsoDate(s.scheduleDate)
    const off = isOffShift(s.shift)
    const span = off
      ? { hours: 0, endMin: 24 * 60 }
      : parseShiftSpan(s.shiftStart || s.shift.startTime, s.shiftEnd || s.shift.endTime)
    let userMap = schedByUser.get(s.employeeId)
    if (!userMap) {
      userMap = new Map()
      schedByUser.set(s.employeeId, userMap)
    }
    userMap.set(dateIso, { hours: span.hours, endMin: span.endMin, isOff: off })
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
      a.actualCheckIn !== null ||
      a.actualCheckOut !== null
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
      fixedOtHours: number
      holidayOtHours: number
      bkoOtHours: number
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

  const fixedTierRules = otTiers.fixed.length > 0 ? otTiers.fixed : otTiers.bko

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

    // Match SalaryRule by positionId, with fallback to site SalaryBase (Position Allowance defaults to 0)
    const siteBaseWage = salaryBase ? Number(salaryBase.minimumWage) : 0
    const matchedSalaryRule = emp.positionId
      ? salaryRules.find((r) => r.positionId === emp.positionId)
      : undefined
    const hasSalaryRuleOrBase = Boolean(matchedSalaryRule) || siteBaseWage > 0
    const ruleBase = matchedSalaryRule
      ? Number(matchedSalaryRule.minimumWage) > 0
        ? Number(matchedSalaryRule.minimumWage)
        : Math.max(0, Number(matchedSalaryRule.baseSalary) - Number(matchedSalaryRule.positionAllowance))
      : 0
    const fullBaseSalary = matchedSalaryRule
      ? matchedSalaryRule.salaryBaseId === null
        ? ruleBase
        : siteBaseWage > 0
          ? siteBaseWage
          : ruleBase
      : siteBaseWage
    const positionAllowance = matchedSalaryRule ? Number(matchedSalaryRule.positionAllowance) : 0
    const hourlyRate = fullBaseSalary > 0 ? Math.round(fullBaseSalary / 173) : 0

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
    let fixedOtAmount = 0
    let holidayOtHours = 0
    let holidayOtAmount = 0

    if (hasSchedule) {
      for (const [dateIso, sched] of workDays) {
        const isAttended = userAtt.has(dateIso)
        const isApprovedLeave = userLeaves.has(dateIso) || userAttLeaves.has(dateIso)
        const isHoliday = holidayMap.has(dateIso)

        if (isAttended || isApprovedLeave) {
          presentDays += 1
          if (isAttended) {
            if (isHoliday) {
              // OT National Holiday replaces Fixed OT on the same shift (tier resets per day)
              holidayOtHours += sched.hours
              holidayOtAmount += computeTieredOvertime(sched.hours, hourlyRate, otTiers.holiday)
            } else if (sched.hours >= 12) {
              // Fixed OT 4h per 12h shift (tier resets from Hour 1 on each attended shift)
              fixedOtHours += 4
              fixedOtAmount += computeTieredOvertime(4, hourlyRate, fixedTierRules)
            }
          }
        } else if (hasShiftEnded(dateIso, sched.endMin, tzOffsetHours, nowMs)) {
          // Cross-midnight night shifts (e.g. 19:00-07:00) only become Alpha after next-day end time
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
    const bkoOtAmount =
      bkoDays > 0 ? bkoDays * computeTieredOvertime(8, hourlyRate, otTiers.bko) : 0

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

    const empBonuses = bonusesByUser.get(emp.id) ?? {
      bonusTotal: 0,
      overtimeAdjTotal: 0,
      deductionAdjTotal: 0,
    }

    const overtimeEarnings =
      fixedOtAmount + holidayOtAmount + bkoOtAmount + empBonuses.overtimeAdjTotal

    // Site Earning Assignments (deduplicate by ruleId so multi-position rows never double-count)
    const applicableEarningsMap = new Map<string, (typeof earningAssignments)[number]>()
    for (const ea of earningAssignments) {
      if (
        ea.earningRule.status === 'active' &&
        ea.earningRule.effectiveFrom <= window.endDate &&
        (!ea.earningRule.effectiveTo || ea.earningRule.effectiveTo >= window.startDate) &&
        (ea.positionId === null || (emp.positionId !== null && ea.positionId === emp.positionId)) &&
        !applicableEarningsMap.has(ea.earningRule.id)
      ) {
        applicableEarningsMap.set(ea.earningRule.id, ea)
      }
    }
    const earningsItems = Array.from(applicableEarningsMap.values()).map((ea) => {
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

    // Site Deduction Assignments (percentage uses Base Salary only; filtered by positionId & deduplicated)
    const applicableDeductionsMap = new Map<string, (typeof deductionAssignments)[number]>()
    for (const da of deductionAssignments) {
      if (
        da.deductionRule.status === 'active' &&
        (da.positionId === null || (emp.positionId !== null && da.positionId === emp.positionId)) &&
        !applicableDeductionsMap.has(da.deductionRule.id)
      ) {
        applicableDeductionsMap.set(da.deductionRule.id, da)
      }
    }
    const deductionItems = Array.from(applicableDeductionsMap.values()).map((da) => {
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

    const needsHrAction = !hasSchedule || !hasSalaryRuleOrBase || isNewHire
    const actionNotes: string[] = []
    if (!hasSchedule) actionNotes.push('Belum ada schedule di periode ini')
    if (!hasSalaryRuleOrBase) actionNotes.push('Belum ada Position/Base Salary rule')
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

    const activeUserIds = employees.map((e) => e.id)
    const activeSet = new Set(activeUserIds)
    const hasOrphanAuto = existingCalcs.some(
      (c) => c.source === 'auto' && !activeSet.has(c.userId),
    )

    const toCreate: Array<{
      userId: string
      payrollPeriodId: string
      effectiveDays: number
      presentDays: number
      alphaDays: number
      alphaDeduction: number
      baseSalary: number
      positionAllowance: number
      earningsAmount: number
      overtimeEarnings: number
      bonusAmount: number
      fixedOtHours: number
      holidayOtHours: number
      bkoOtHours: number
      totalDeductions: number
      grossSalary: number
      netPay: number
      earningsSnapshot: Prisma.InputJsonValue
      deductionsSnapshot: Prisma.InputJsonValue
      overtimeSnapshot: Prisma.InputJsonValue
      source: string
      isNewHire: boolean
      needsHrAction: boolean
      hrActionNote: string | null
      calculatedAt: Date
    }> = []

    const toUpdate: typeof pendingUpserts = []

    for (const item of pendingUpserts) {
      const existing = existingMap.get(item.userId)
      if (!existing) {
        toCreate.push({
          userId: item.userId,
          payrollPeriodId: periodId,
          ...item.payload,
        })
        continue
      }

      const p = item.payload
      const unchanged =
        existing.source === 'auto' &&
        existing.effectiveDays === p.effectiveDays &&
        existing.presentDays === p.presentDays &&
        existing.alphaDays === p.alphaDays &&
        Number(existing.alphaDeduction) === p.alphaDeduction &&
        Number(existing.baseSalary) === p.baseSalary &&
        Number(existing.positionAllowance) === p.positionAllowance &&
        Number(existing.earningsAmount) === p.earningsAmount &&
        Number(existing.overtimeEarnings) === p.overtimeEarnings &&
        Number(existing.bonusAmount) === p.bonusAmount &&
        Number(existing.fixedOtHours) === p.fixedOtHours &&
        Number(existing.holidayOtHours) === p.holidayOtHours &&
        Number(existing.bkoOtHours) === p.bkoOtHours &&
        Number(existing.totalDeductions) === p.totalDeductions &&
        Number(existing.grossSalary) === p.grossSalary &&
        Number(existing.netPay) === p.netPay &&
        existing.isNewHire === p.isNewHire &&
        existing.needsHrAction === p.needsHrAction &&
        existing.hrActionNote === p.hrActionNote &&
        JSON.stringify(existing.earningsSnapshot ?? []) === JSON.stringify(p.earningsSnapshot) &&
        JSON.stringify(existing.deductionsSnapshot ?? {}) === JSON.stringify(p.deductionsSnapshot) &&
        JSON.stringify(existing.overtimeSnapshot ?? {}) === JSON.stringify(p.overtimeSnapshot)

      if (!unchanged) {
        toUpdate.push(item)
      }
    }

    return {
      activeUserIds,
      hasOrphanAuto,
      toCreate,
      toUpdate,
      syncedCount,
      skippedProtectedCount,
    }
  }

  const persistPrepared = async (
    tx: Prisma.TransactionClient,
    site: { id: string; code: string },
    window: PeriodWindow,
    initialPeriod: Awaited<ReturnType<typeof ensureSitePeriod>>,
    freshPeriod: {
      lockedAt: Date | null
      startDate: Date
      endDate: Date
      notes: string | null
    },
    prepared: Awaited<ReturnType<typeof computeAndPrepare>>,
  ) => {
    let period = initialPeriod
    const freshMeta = parsePeriodNotesMeta(freshPeriod.notes)
    const needsWindowSync =
      toIsoDate(freshPeriod.startDate) !== window.startIso ||
      toIsoDate(freshPeriod.endDate) !== window.endIso ||
      freshMeta.cutoffDay !== window.cutoffDay ||
      freshMeta.followPrevCutoff !== window.followPrevCutoff

    if (prepared.hasOrphanAuto) {
      await tx.payrollCalculation.deleteMany({
        where: {
          payrollPeriodId: period.id,
          source: 'auto',
          userId: { notIn: prepared.activeUserIds },
        },
      })
    }

    if (prepared.toCreate.length > 0) {
      await tx.payrollCalculation.createMany({
        data: prepared.toCreate,
        skipDuplicates: true,
      })
    }

    const BULK_UPDATE_CHUNK = 200
    const now = new Date()
    for (let i = 0; i < prepared.toUpdate.length; i += BULK_UPDATE_CHUNK) {
      const chunk = prepared.toUpdate.slice(i, i + BULK_UPDATE_CHUNK)
      const valueRows = chunk.map((item) => {
        const p = item.payload
        return Prisma.sql`(
          ${item.userId}::text,
          ${p.effectiveDays}::integer,
          ${p.presentDays}::integer,
          ${p.alphaDays}::integer,
          ${p.alphaDeduction}::numeric,
          ${p.baseSalary}::numeric,
          ${p.positionAllowance}::numeric,
          ${p.earningsAmount}::numeric,
          ${p.overtimeEarnings}::numeric,
          ${p.bonusAmount}::numeric,
          ${p.fixedOtHours}::numeric,
          ${p.holidayOtHours}::numeric,
          ${p.bkoOtHours}::numeric,
          ${p.totalDeductions}::numeric,
          ${p.grossSalary}::numeric,
          ${p.netPay}::numeric,
          ${JSON.stringify(p.earningsSnapshot)}::jsonb,
          ${JSON.stringify(p.deductionsSnapshot)}::jsonb,
          ${JSON.stringify(p.overtimeSnapshot)}::jsonb,
          ${p.source}::text,
          ${p.isNewHire}::boolean,
          ${p.needsHrAction}::boolean,
          ${p.hrActionNote ?? null}::text,
          ${p.calculatedAt}::timestamp,
          ${now}::timestamp
        )`
      })

      await tx.$executeRaw`
        UPDATE "payroll_calculations" AS pc
        SET
          "effectiveDays" = v.effective_days,
          "presentDays" = v.present_days,
          "alphaDays" = v.alpha_days,
          "alphaDeduction" = v.alpha_deduction,
          "baseSalary" = v.base_salary,
          "positionAllowance" = v.position_allowance,
          "earningsAmount" = v.earnings_amount,
          "overtimeEarnings" = v.overtime_earnings,
          "bonusAmount" = v.bonus_amount,
          "fixedOtHours" = v.fixed_ot_hours,
          "holidayOtHours" = v.holiday_ot_hours,
          "bkoOtHours" = v.bko_ot_hours,
          "totalDeductions" = v.total_deductions,
          "grossSalary" = v.gross_salary,
          "netPay" = v.net_pay,
          "earningsSnapshot" = v.earnings_snapshot,
          "deductionsSnapshot" = v.deductions_snapshot,
          "overtimeSnapshot" = v.overtime_snapshot,
          "source" = v.source,
          "isNewHire" = v.is_new_hire,
          "needsHrAction" = v.needs_hr_action,
          "hrActionNote" = v.hr_action_note,
          "calculatedAt" = v.calculated_at,
          "updatedAt" = v.updated_at
        FROM (VALUES ${Prisma.join(valueRows)}) AS v(
          user_id,
          effective_days,
          present_days,
          alpha_days,
          alpha_deduction,
          base_salary,
          position_allowance,
          earnings_amount,
          overtime_earnings,
          bonus_amount,
          fixed_ot_hours,
          holiday_ot_hours,
          bko_ot_hours,
          total_deductions,
          gross_salary,
          net_pay,
          earnings_snapshot,
          deductions_snapshot,
          overtime_snapshot,
          source,
          is_new_hire,
          needs_hr_action,
          hr_action_note,
          calculated_at,
          updated_at
        )
        WHERE pc."payrollPeriodId" = ${period.id}
          AND pc."userId" = v.user_id
      `
    }

    if (options.recordAuditLog !== false) {
      await tx.payrollAuditLog.create({
        data: {
          payrollPeriodId: period.id,
          siteId: site.id,
          actorId: options.actorId ?? null,
          actorName: options.actorName ?? 'System',
          action: 'SYNC_AUTO',
          summary: `Sync App ${site.code} (${window.monthLabel}): ${prepared.syncedCount} karyawan dihitung ulang${prepared.skippedProtectedCount > 0 ? `, ${prepared.skippedProtectedCount} baris Edited/Excel dipertahankan` : ''}.`,
          details: {
            syncedCount: prepared.syncedCount,
            skippedProtectedCount: prepared.skippedProtectedCount,
            monthKey: window.monthKey,
          },
        },
      })
    }

    const syncedMeta: PeriodNotesMeta = {
      ...freshMeta,
      cutoffDay: window.cutoffDay,
      followPrevCutoff: window.followPrevCutoff,
      lastSyncedAt: new Date().toISOString(),
    }
    period = await tx.payrollPeriod.update({
      where: { id: period.id },
      data: {
        ...(needsWindowSync ? { startDate: window.startDate, endDate: window.endDate } : {}),
        notes: JSON.stringify(syncedMeta),
      },
    })

    return {
      period,
      window,
      syncedCount: prepared.syncedCount,
      skippedProtectedCount: prepared.skippedProtectedCount,
    }
  }

  if (options.tx) {
    const tx = options.tx
    if (!options.skipSiteLock) {
      await tx.$executeRaw`SELECT id FROM sites WHERE id = ${options.siteId} FOR UPDATE`
    }
    const site =
      options.preloadedSite ??
      (await tx.site.findUnique({
        where: { id: options.siteId },
        select: { id: true, name: true, code: true, cutoffDay: true, timezone: true },
      }))
    if (!site) throw new Error('Site not found')

    const window =
      options.preloadedWindow ??
      (await resolveSitePeriodWindow(site.id, site.cutoffDay, {
        monthKey: options.monthKey,
        db: tx,
      }))
    const period = await ensureSitePeriod(site.id, window, tx)

    await tx.$executeRaw`SELECT id FROM payroll_periods WHERE id = ${period.id} FOR UPDATE`
    const freshPeriod = await tx.payrollPeriod.findUnique({
      where: { id: period.id },
      select: { lockedAt: true, startDate: true, endDate: true, notes: true },
    })
    if (!freshPeriod || freshPeriod.lockedAt) {
      throw new Error('Periode sudah Finalized & Locked. Sync diblokir untuk mencegah perubahan backdate.')
    }

    const prepared = await computeAndPrepare(tx, site, window, period.id)
    return persistPrepared(tx, site, window, period, freshPeriod, prepared)
  }

  const site =
    options.preloadedSite ??
    (await prisma.site.findUnique({
      where: { id: options.siteId },
      select: { id: true, name: true, code: true, cutoffDay: true, timezone: true },
    }))
  if (!site) throw new Error('Site not found')

  const window =
    options.preloadedWindow ??
    (await resolveSitePeriodWindow(site.id, site.cutoffDay, {
      monthKey: options.monthKey,
    }))
  const period = await ensureSitePeriod(site.id, window)
  if (period.lockedAt) {
    throw new Error('Periode sudah Finalized & Locked. Sync diblokir untuk mencegah perubahan backdate.')
  }

  const prepared = await computeAndPrepare(prisma, site, window, period.id)

  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT id FROM sites WHERE id = ${options.siteId} FOR UPDATE`
      await tx.$executeRaw`SELECT id FROM payroll_periods WHERE id = ${period.id} FOR UPDATE`
      const freshPeriod = await tx.payrollPeriod.findUnique({
        where: { id: period.id },
        select: { lockedAt: true, startDate: true, endDate: true, notes: true },
      })
      if (!freshPeriod || freshPeriod.lockedAt) {
        throw new Error('Periode sudah Finalized & Locked. Sync diblokir untuk mencegah perubahan backdate.')
      }
      return persistPrepared(tx, site, window, period, freshPeriod, prepared)
    },
    { timeout: 30000 },
  )
}

export function getLastSyncedTimestamp(
  periodNotes: string | null | undefined,
  calculations: Array<{ calculatedAt: Date }>,
): number {
  const meta = parsePeriodNotesMeta(periodNotes)
  const metaTs = meta.lastSyncedAt ? Date.parse(meta.lastSyncedAt) : 0
  let maxCalcTs = Number.isFinite(metaTs) ? metaTs : 0
  for (const c of calculations) {
    const ts = c.calculatedAt.getTime()
    if (ts > maxCalcTs) maxCalcTs = ts
  }
  return maxCalcTs
}

export interface SiteValidationPreloadedInputs {
  employees: Array<{ id: string; name: string; positionId: string | null; joinDate: Date | null }>
  schedules: Array<{
    employeeId: string
    scheduleDate: Date
    shift: { code: string | null; name: string | null }
  }>
  attendances: Array<{ date: Date }>
  salaryBase: { id: string; minimumWage: Prisma.Decimal | number } | null
  salaryRules: Array<{ positionId: string }>
  calculations: Array<{ userId: string; source: string; baseSalary: Prisma.Decimal | number }>
}

export async function checkSitePayrollStaleness(params: {
  siteId: string
  siteTimezone?: string | null
  window: PeriodWindow
  periodId: string
  periodNotes: string | null | undefined
  calculations: Array<{ userId: string; calculatedAt: Date }>
  preloaded?: {
    activeEmployeeCount: number
    maxUserUpdatedAt: Date | null
    schedules: Array<{
      employeeId: string
      scheduleDate: Date
      updatedAt: Date
      shift: { code: string | null; name: string | null; startTime: string; endTime: string }
    }>
    attendances: Array<{
      userId: string
      date: Date
      actualCheckIn: Date | null
      actualCheckOut: Date | null
    }>
  }
  db?: Prisma.TransactionClient | typeof prisma
}): Promise<boolean> {
  const db = params.db ?? prisma
  const { siteId, window, periodId, periodNotes, calculations } = params

  if (calculations.length === 0) {
    const activeCount = params.preloaded
      ? params.preloaded.activeEmployeeCount
      : await db.user.count({ where: { siteId, status: 'ACTIVE' } })
    return activeCount > 0
  }

  const lastSyncedTs = getLastSyncedTimestamp(periodNotes, calculations)
  if (lastSyncedTs <= 0) return true

  const [
    userAgg,
    schedAgg,
    attAgg,
    leaveAgg,
    bkoAgg,
    swapAgg,
    salaryBaseAgg,
    salaryRuleAgg,
    earningAgg,
    earningAssignAgg,
    deductionAgg,
    deductionAssignAgg,
    overtimeAgg,
    holidayAgg,
    bonusAgg,
  ] = await Promise.all([
    params.preloaded
      ? Promise.resolve({
          _count: { _all: params.preloaded.activeEmployeeCount },
          _max: { updatedAt: params.preloaded.maxUserUpdatedAt },
        })
      : db.user.aggregate({
          where: { siteId, status: 'ACTIVE' },
          _count: { _all: true },
          _max: { updatedAt: true },
        }),
    params.preloaded
      ? Promise.resolve(null)
      : db.schedule.aggregate({
          where: {
            employee: { siteId },
            scheduleDate: { gte: window.startDate, lte: window.endDate },
          },
          _max: { updatedAt: true },
        }),
    params.preloaded
      ? Promise.resolve(null)
      : db.attendance.aggregate({
          where: {
            user: { siteId },
            date: { gte: window.startDate, lte: window.endDate },
          },
          _max: { actualCheckIn: true, actualCheckOut: true },
        }),
    db.leave.aggregate({
      where: {
        user: { siteId },
        status: 'Approved',
        startDate: { lte: window.endDate },
        endDate: { gte: window.startDate },
      },
      _max: { updatedAt: true },
    }),
    db.bkoAssignment.aggregate({
      where: {
        status: 'Aktif',
        substitute: { siteId },
        leave: {
          status: 'Approved',
          startDate: { lte: window.endDate },
          endDate: { gte: window.startDate },
        },
      },
      _max: { updatedAt: true },
    }),
    db.shiftSwap.aggregate({
      where: {
        siteId,
        status: 'Approved',
        swapDate: { gte: window.startDate, lte: window.endDate },
      },
      _max: { updatedAt: true },
    }),
    db.salaryBase.aggregate({
      where: { siteId, effectiveDate: { lte: window.endDate } },
      _max: { updatedAt: true },
    }),
    db.salaryRule.aggregate({
      where: { siteId, effectiveDate: { lte: window.endDate } },
      _max: { updatedAt: true },
    }),
    db.payrollEarning.aggregate({ _max: { updatedAt: true } }),
    db.payrollEarningAssignment.aggregate({ where: { siteId }, _max: { updatedAt: true } }),
    db.deductionRule.aggregate({ _max: { updatedAt: true } }),
    db.deductionRuleSiteAssignment.aggregate({ where: { siteId }, _max: { updatedAt: true } }),
    db.overtimeRule.aggregate({ _max: { updatedAt: true } }),
    db.payrollNationalHoliday.aggregate({ _max: { updatedAt: true } }),
    db.payrollBonus.aggregate({ where: { payrollPeriodId: periodId }, _max: { updatedAt: true } }),
  ])

  if (userAgg._count._all !== calculations.length) {
    return true
  }

  let maxScheduleTs = schedAgg?._max.updatedAt?.getTime() ?? 0
  let maxAttTs = Math.max(
    attAgg?._max.actualCheckIn?.getTime() ?? 0,
    attAgg?._max.actualCheckOut?.getTime() ?? 0,
  )

  if (params.preloaded) {
    for (const s of params.preloaded.schedules) {
      const ts = s.updatedAt.getTime()
      if (ts > maxScheduleTs) maxScheduleTs = ts
    }
    for (const a of params.preloaded.attendances) {
      const ci = a.actualCheckIn?.getTime() ?? 0
      const co = a.actualCheckOut?.getTime() ?? 0
      if (ci > maxAttTs) maxAttTs = ci
      if (co > maxAttTs) maxAttTs = co
    }
  }

  const timestamps = [
    userAgg._max.updatedAt?.getTime() ?? 0,
    maxScheduleTs,
    maxAttTs,
    leaveAgg._max.updatedAt?.getTime() ?? 0,
    bkoAgg._max.updatedAt?.getTime() ?? 0,
    swapAgg._max.updatedAt?.getTime() ?? 0,
    salaryBaseAgg._max.updatedAt?.getTime() ?? 0,
    salaryRuleAgg._max.updatedAt?.getTime() ?? 0,
    earningAgg._max.updatedAt?.getTime() ?? 0,
    earningAssignAgg._max.updatedAt?.getTime() ?? 0,
    deductionAgg._max.updatedAt?.getTime() ?? 0,
    deductionAssignAgg._max.updatedAt?.getTime() ?? 0,
    overtimeAgg._max.updatedAt?.getTime() ?? 0,
    holidayAgg._max.updatedAt?.getTime() ?? 0,
    bonusAgg._max.updatedAt?.getTime() ?? 0,
  ]

  if (timestamps.some((ts) => ts > lastSyncedTs)) {
    return true
  }

  // Check if any non-off scheduled shift crossed its end time between lastSyncedTs and now without check-in
  if (params.preloaded && params.preloaded.schedules.length > 0) {
    const nowMs = Date.now()
    const tzOffsetHours = getSiteTzOffsetHours(params.siteTimezone)
    const attByEmpDate = new Set<string>()
    for (const a of params.preloaded.attendances) {
      attByEmpDate.add(`${a.userId}|${toIsoDate(a.date)}`)
    }
    for (const s of params.preloaded.schedules) {
      if (isOffShift(s.shift)) continue
      const dateIso = toIsoDate(s.scheduleDate)
      if (attByEmpDate.has(`${s.employeeId}|${dateIso}`)) continue
      const span = parseShiftSpan(s.shift.startTime, s.shift.endTime)
      const [y, m, d] = dateIso.split('-').map(Number)
      const shiftEndUtcMs = Date.UTC(y, m - 1, d, 0, 0, 0, 0) + span.endMin * 60_000 - tzOffsetHours * 3_600_000
      if (shiftEndUtcMs > lastSyncedTs && shiftEndUtcMs <= nowMs) {
        return true
      }
    }
  }

  return false
}

function formatShortIdDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  if (!y || !m || !d) return iso
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d)))
}

export async function buildSiteValidationIssues(
  siteId: string,
  window: PeriodWindow,
  periodNotes: string | null | undefined,
  db: Prisma.TransactionClient | typeof prisma = prisma,
  preloaded?: Partial<SiteValidationPreloadedInputs>,
): Promise<SiteValidationIssue[]> {
  const [employees, schedules, attendances, salaryBase, salaryRules, calculations] = await Promise.all([
    preloaded?.employees
      ? Promise.resolve(preloaded.employees)
      : db.user.findMany({
          where: { siteId, status: 'ACTIVE' },
          select: { id: true, name: true, positionId: true, joinDate: true },
          orderBy: { name: 'asc' },
        }),
    preloaded?.schedules
      ? Promise.resolve(preloaded.schedules)
      : db.schedule.findMany({
          where: {
            employee: { siteId },
            scheduleDate: { gte: window.startDate, lte: window.endDate },
          },
          select: { employeeId: true, scheduleDate: true, shift: { select: { code: true, name: true } } },
        }),
    preloaded?.attendances
      ? Promise.resolve(preloaded.attendances)
      : db.attendance.findMany({
          where: {
            user: { siteId },
            date: { gte: window.startDate, lte: window.endDate },
          },
          select: { date: true },
        }),
    preloaded?.salaryBase !== undefined
      ? Promise.resolve(preloaded.salaryBase)
      : db.salaryBase.findFirst({
          where: {
            siteId,
            effectiveDate: { lte: window.endDate },
          },
          orderBy: { effectiveDate: 'desc' },
          select: { id: true, minimumWage: true },
        }),
    preloaded?.salaryRules
      ? Promise.resolve(preloaded.salaryRules)
      : db.salaryRule.findMany({
          where: {
            siteId,
            status: 'active',
            effectiveDate: { lte: window.endDate },
            OR: [{ endDate: null }, { endDate: { gte: window.startDate } }],
          },
          select: { positionId: true },
        }),
    preloaded?.calculations
      ? Promise.resolve(preloaded.calculations)
      : db.payrollCalculation.findMany({
          where: {
            payrollPeriod: { siteId, month: window.monthDate },
          },
          select: { userId: true, source: true, baseSalary: true },
        }),
  ])

  const meta = parsePeriodNotesMeta(periodNotes)
  const ackMap = meta.acknowledgedIssues ?? {}
  const issues: SiteValidationIssue[] = []

  if (window.cutoffTransition) {
    const t = window.cutoffTransition
    const ack = ackMap['CUTOFF_TRANSITION']
    issues.push({
      id: 'CUTOFF_TRANSITION',
      code: 'CUTOFF_TRANSITION',
      severity: 'warning',
      title: `Perubahan tanggal cut-off (${formatCutoffLabel(t.fromCutoffDay)} ke ${formatCutoffLabel(t.toCutoffDay)})`,
      description: `Periode disambung otomatis menjadi ${window.cutoffRangeLabel} (${t.totalDays} hari) agar tidak ada hari terlewat atau ganda. Cek ulang jadwal dan gaji sebelum Finalize.`,
      affectedCount: t.totalDays,
      affectedEmployees: [],
      acknowledged: Boolean(ack),
      acknowledgedBy: ack?.acknowledgedBy,
      acknowledgedAt: ack?.acknowledgedAt,
      acknowledgeNote: ack?.note,
    })
  }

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
    const attendanceClause =
      attOnMissingDates > 0 ? `, namun tercatat ${attOnMissingDates} absensi masuk` : ''
    issues.push({
      id: 'SITE_SCHEDULE_GAP',
      code: 'SITE_SCHEDULE_GAP',
      severity: 'warning',
      title: `${missingDates.length} hari belum punya jadwal kerja`,
      description:
        missingDates.length === 1
          ? `Tanggal ${formatShortIdDate(firstMissing)} belum ada jadwal${attendanceClause}. Pastikan data kehadiran sudah sesuai sebelum Finalize.`
          : `Periode ${formatShortIdDate(firstMissing)} – ${formatShortIdDate(lastMissing)} belum ada jadwal${attendanceClause}. Pastikan data kehadiran sudah sesuai sebelum Finalize.`,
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
      title: `${noSchedEmployees.length} karyawan belum punya jadwal kerja`,
      description:
        'Karyawan ini tidak dikenakan potongan Alpha otomatis. Lengkapi jadwal kerja atau sesuaikan nominalnya di Employee Payroll sebelum Finalize.',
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
  const hasSiteBaseSalary = Boolean(salaryBase && Number(salaryBase.minimumWage) > 0)
  const salaryPosSet = new Set(salaryRules.map((r) => r.positionId))
  const calcMap = new Map(calculations.map((c) => [c.userId, c]))
  const noSalaryEmployees = employees.filter((e) => {
    const calc = calcMap.get(e.id)
    if (calc && calc.source !== 'auto' && Number(calc.baseSalary) > 0) return false
    if (e.positionId && salaryPosSet.has(e.positionId)) return false
    return !hasSiteBaseSalary
  })
  if (noSalaryEmployees.length > 0) {
    const ack = ackMap['MISSING_SALARY_RULE']
    issues.push({
      id: 'MISSING_SALARY_RULE',
      code: 'MISSING_SALARY_RULE',
      severity: 'action_required',
      title: `${noSalaryEmployees.length} karyawan belum punya gaji pokok`,
      description:
        'Aturan gaji pokok untuk jabatan/site ini belum diatur. Lengkapi di Manage Salary atau edit manual di Employee Payroll.',
      affectedCount: noSalaryEmployees.length,
      affectedEmployees: noSalaryEmployees.map((e) => ({
        userId: e.id,
        name: e.name,
        detail: 'Gaji pokok Rp 0',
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
      title: `${newHires.length} karyawan baru (hitung prorate)`,
      description:
        'Tanggal bergabung masuk dalam periode cut-off ini. Pastikan nominal gaji prorate sudah sesuai sebelum Finalize.',
      affectedCount: newHires.length,
      affectedEmployees: newHires.map((e) => ({
        userId: e.id,
        name: e.name,
        detail: e.joinDate ? `Masuk ${formatShortIdDate(toIsoDate(e.joinDate))}` : undefined,
      })),
      acknowledged: Boolean(ack),
      acknowledgedBy: ack?.acknowledgedBy,
      acknowledgedAt: ack?.acknowledgedAt,
      acknowledgeNote: ack?.note,
    })
  }

  return issues
}
