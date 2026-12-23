/**
 * Timezone utility for GMT+7 (Southeast Asia)
 * All time comparisons should use this for consistency
 */

export const BUSINESS_TIMEZONE = 'Asia/Jakarta'

export type SiteTimezone = 'WIB' | 'WITA' | 'WIT'

export const SITE_TIMEZONES: Record<SiteTimezone, string> = {
  WIB: 'Asia/Jakarta',
  WITA: 'Asia/Makassar',
  WIT: 'Asia/Jayapura',
}

export const SITE_TIMEZONE_OFFSETS: Record<SiteTimezone, string> = {
  WIB: '+07:00',
  WITA: '+08:00',
  WIT: '+09:00',
}

export function getIanaTimezone(timezone: SiteTimezone | string | null | undefined): string {
  if (timezone && timezone in SITE_TIMEZONES) {
    return SITE_TIMEZONES[timezone as SiteTimezone]
  }
  if (timezone && Object.values(SITE_TIMEZONES).includes(timezone)) {
    return timezone
  }
  return BUSINESS_TIMEZONE
}

export function getSiteTimezoneOffset(timezone: SiteTimezone | string | null | undefined): string {
  if (timezone && timezone in SITE_TIMEZONE_OFFSETS) {
    return SITE_TIMEZONE_OFFSETS[timezone as SiteTimezone]
  }
  if (timezone === 'Asia/Makassar') return '+08:00'
  if (timezone === 'Asia/Jayapura') return '+09:00'
  return '+07:00'
}

/** Combine a site-local YYYY-MM-DD date and HH:MM[:SS] time into an exact UTC Date. */
export function parseSiteDateTime(
  dateString: string,
  timeString: string,
  timezone: SiteTimezone | string | null | undefined = 'WIB'
): Date {
  const datePart = dateString.trim().slice(0, 10)
  const timeMatch = timeString.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart) || !timeMatch) {
    return new Date(Number.NaN)
  }
  const hh = Number(timeMatch[1])
  const mm = Number(timeMatch[2])
  const ss = Number(timeMatch[3] ?? '0')
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59 || ss < 0 || ss > 59) {
    return new Date(Number.NaN)
  }
  const pad = (n: number) => String(n).padStart(2, '0')
  return new Date(`${datePart}T${pad(hh)}:${pad(mm)}:${pad(ss)}${getSiteTimezoneOffset(timezone)}`)
}

/** Format an instant as YYYY-MM-DDTHH:mm in the selected site timezone for datetime-local inputs. */
export function formatDateTimeLocalInTimezone(
  value: string | Date | null | undefined,
  timezone: SiteTimezone | string | null | undefined = 'WIB'
): string {
  if (!value) return ''
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return getBusinessDateTime(date, timezone || 'WIB').slice(0, 16)
}

/** Parse a datetime-local value (YYYY-MM-DDTHH:mm) using the selected site timezone. */
export function parseDateTimeLocalInTimezone(
  value: string,
  timezone: SiteTimezone | string | null | undefined = 'WIB'
): Date | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2}))?$/)
  if (!match) return null
  const parsed = parseSiteDateTime(match[1], `${match[2]}:${match[3] ?? '00'}`, timezone)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function getDateTimeFormatter(timezone: SiteTimezone | string = 'WIB') {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: getIanaTimezone(timezone),
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
  hourCycle: 'h23',
  })
}

/** Return the current calendar date in the selected site timezone as YYYY-MM-DD. */
export function getBusinessDate(date = new Date(), timezone: SiteTimezone | string = 'WIB'): string {
  const parts = Object.fromEntries(getDateTimeFormatter(timezone).formatToParts(date).map(({ type, value }) => [type, value]))
  return `${parts.year}-${parts.month}-${parts.day}`
}

/** Format a business date for Indonesian users as DD-MM-YYYY. */
export function formatBusinessDate(dateString: string): string {
  const datePart = dateString.match(/^(\d{4})-(\d{2})-(\d{2})/)?.slice(1) ?? dateString.split('-')
  const [year, month, day] = datePart
  return `${day}-${month}-${year}`
}

/** Parse date-only input without JavaScript's UTC date-only interpretation. */
export function parseBusinessDate(dateString: string): Date {
  const [year, month, day] = dateString.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0))
}

export function getBusinessDateRange(dateFrom: string, dateTo = dateFrom) {
  return {
    from: parseBusinessDate(dateFrom),
    to: new Date(parseBusinessDate(dateTo).getTime() + 24 * 60 * 60 * 1000 - 1),
  }
}

export function getBusinessDateRangeForPreset(preset: string, today = getBusinessDate()) {
  const current = parseBusinessDate(today)
  const start = new Date(current)
  const end = new Date(current)
  const weekday = current.getUTCDay()

  if (preset === 'yesterday') {
    start.setUTCDate(start.getUTCDate() - 1)
    end.setUTCDate(end.getUTCDate() - 1)
  } else if (preset === 'week') {
    start.setUTCDate(start.getUTCDate() - (weekday === 0 ? 6 : weekday - 1))
  } else if (preset === 'month') {
    start.setUTCDate(1)
  }

  const toDate = (value: Date) => value.toISOString().slice(0, 10)
  return { dateFrom: toDate(start), dateTo: toDate(end) }
}

export function getBusinessDateTime(date = new Date(), timezone: SiteTimezone | string = 'WIB'): string {
  const parts = Object.fromEntries(getDateTimeFormatter(timezone).formatToParts(date).map(({ type, value }) => [type, value]))
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`
}

/** Format an instant for dashboard display in the business timezone. */
export function formatBusinessDateTime(date: Date): string {
  return getBusinessDateTime(date).replace('T', ' ')
}

/** Return UTC date bounds built from the current calendar date in Asia/Jakarta. */
export function getBusinessDateBounds(date = new Date()) {
  const businessDate = getBusinessDate(date)
  const start = parseBusinessDate(businessDate)
  const end = new Date(start)
  end.setUTCDate(end.getUTCDate() + 1)

  const weekAgo = new Date(start)
  weekAgo.setUTCDate(weekAgo.getUTCDate() - 7)

  const monthStart = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1))
  const monthEnd = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1))

  return { todayStart: start, todayEnd: end, weekAgo, monthStart, monthEnd }
}

/** Backwards-compatible GMT+7 helpers. */
export function getCurrentTimeGMT7(): Date { return new Date() }
export function toGMT7(date: Date): Date { return date }


/**
 * Parse a date string (YYYY-MM-DD) as a local date in GMT+7
 * This ensures the date is treated as a local date, not UTC
 */
export function parseLocalDate(dateString: string): Date {
  return parseBusinessDate(dateString)
}

/**
 * Parse a time string (HH:MM) and create a Date object
 * combined with a date string (YYYY-MM-DD)
 */
export function parseLocalDateTime(
  dateString: string,
  timeString: string,
  timezone: SiteTimezone | string | null | undefined = 'WIB'
): Date {
  return parseSiteDateTime(dateString, timeString, timezone)
}
