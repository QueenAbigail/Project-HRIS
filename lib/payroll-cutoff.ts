export const CUTOFF_NUMERIC_DAYS = [
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  '11',
  '12',
  '13',
  '14',
  '15',
  '16',
  '17',
  '18',
  '19',
  '20',
  '21',
  '22',
  '23',
  '24',
  '25',
  '26',
  '27',
  '28',
  '29',
] as const

export type CutoffNumericDay = (typeof CUTOFF_NUMERIC_DAYS)[number]
export type CutoffOption = CutoffNumericDay | 'end_of_month'

export function isValidCutoffOption(val: string): val is CutoffOption {
  if (val === 'end_of_month') return true
  return (CUTOFF_NUMERIC_DAYS as readonly string[]).includes(val)
}

export function normalizeCutoffDay(raw?: string | null): CutoffOption {
  if (raw && isValidCutoffOption(raw)) return raw
  return 'end_of_month'
}

export function formatCutoffLabel(cutoffDay: CutoffOption): string {
  if (cutoffDay === 'end_of_month') return 'End Date'
  return `Tanggal ${cutoffDay}`
}

function getEffectiveCutoffEndDay(
  cutoffNum: number,
  year: number,
  monthZeroIndexed: number,
): number {
  const daysInMonth = new Date(Date.UTC(year, monthZeroIndexed + 1, 0)).getUTCDate()
  return Math.min(cutoffNum, daysInMonth)
}

export function resolveCutoffMonthDates(
  rawCutoffDay: string | null | undefined,
  options?: { monthKey?: string | null; referenceDate?: Date },
): {
  cutoffDay: CutoffOption
  targetYear: number
  targetMonth: number
  startDate: Date
  endDate: Date
} {
  const cutoffDay = normalizeCutoffDay(rawCutoffDay)
  const ref = options?.referenceDate ?? new Date()

  let targetYear: number
  let targetMonth: number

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
    if (cutoffDay !== 'end_of_month') {
      const refEndDay = getEffectiveCutoffEndDay(Number(cutoffDay), targetYear, targetMonth)
      if (refDay > refEndDay) {
        targetMonth += 1
        if (targetMonth > 11) {
          targetMonth = 0
          targetYear += 1
        }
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
    const prevEndDay = getEffectiveCutoffEndDay(cutoffNum, prevYear, prevMonth)
    startDate = new Date(Date.UTC(prevYear, prevMonth, prevEndDay + 1, 0, 0, 0, 0))

    const endDay = getEffectiveCutoffEndDay(cutoffNum, targetYear, targetMonth)
    endDate = new Date(Date.UTC(targetYear, targetMonth, endDay, 23, 59, 59, 999))
  }

  return { cutoffDay, targetYear, targetMonth, startDate, endDate }
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function formatCutoffRange(startDate: Date, endDate: Date): string {
  const fmt = (d: Date) =>
    `${pad2(d.getUTCDate())}/${pad2(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`
  return `${fmt(startDate)} - ${fmt(endDate)}`
}

export function addUtcDays(date: Date, days: number): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + days, 0, 0, 0, 0),
  )
}

export function diffUtcDaysInclusive(start: Date, end: Date): number {
  const startUtc = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate())
  const endUtc = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate())
  return Math.round((endUtc - startUtc) / 86400000) + 1
}

export function parseIsoUtcDate(iso: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0))
}

export function previewStitchedCutoffRange(
  cutoffDay: CutoffOption,
  monthKey: string,
  prevEndDateIso?: string | null,
): { rangeLabel: string; isStitchedTransition: boolean; totalDays: number } {
  const resolved = resolveCutoffMonthDates(cutoffDay, { monthKey })
  let startDate = resolved.startDate
  const endDate = resolved.endDate
  let isStitchedTransition = false

  if (prevEndDateIso) {
    const prevEnd = parseIsoUtcDate(prevEndDateIso)
    if (prevEnd) {
      const stitched = addUtcDays(prevEnd, 1)
      if (stitched.getTime() <= endDate.getTime()) {
        if (stitched.getTime() !== resolved.startDate.getTime()) {
          isStitchedTransition = true
        }
        startDate = stitched
      }
    }
  }

  return {
    rangeLabel: formatCutoffRange(startDate, endDate),
    isStitchedTransition,
    totalDays: diffUtcDaysInclusive(startDate, endDate),
  }
}
