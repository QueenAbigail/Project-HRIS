import { z } from 'zod'
import type { PayrollNationalHoliday } from '@prisma/client'

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const utc = new Date(Date.UTC(y, m - 1, d))
  return (
    utc.getUTCFullYear() === y &&
    utc.getUTCMonth() === m - 1 &&
    utc.getUTCDate() === d
  )
}

export function toUtcDate(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000Z`)
}

export function formatIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10)
}

const isoDateSchema = z
  .string()
  .trim()
  .refine(isValidIsoDate, 'Date must be a valid YYYY-MM-DD date')

export const holidayInputSchema = z.object({
  date: isoDateSchema,
  name: z
    .string()
    .trim()
    .min(1, 'Holiday name is required')
    .max(160, 'Holiday name cannot exceed 160 characters'),
  isActive: z.boolean().default(true),
})

export const holidayPatchSchema = z
  .object({
    date: isoDateSchema.optional(),
    name: z
      .string()
      .trim()
      .min(1, 'Holiday name is required')
      .max(160, 'Holiday name cannot exceed 160 characters')
      .optional(),
    isActive: z.boolean().optional(),
  })
  .refine(
    (val) => val.date !== undefined || val.name !== undefined || val.isActive !== undefined,
    { message: 'At least one field must be provided' },
  )

export type HolidayInput = z.infer<typeof holidayInputSchema>
export type HolidayPatchInput = z.infer<typeof holidayPatchSchema>

export function toHolidayCreateData(input: HolidayInput) {
  return {
    date: toUtcDate(input.date),
    year: Number(input.date.slice(0, 4)),
    name: input.name,
    isActive: input.isActive,
  }
}

export function toHolidayUpdateData(input: HolidayPatchInput) {
  const data: {
    date?: Date
    year?: number
    name?: string
    isActive?: boolean
  } = {}

  if (input.date !== undefined) {
    data.date = toUtcDate(input.date)
    data.year = Number(input.date.slice(0, 4))
  }
  if (input.name !== undefined) {
    data.name = input.name
  }
  if (input.isActive !== undefined) {
    data.isActive = input.isActive
  }
  return data
}

export function serializeHoliday(row: PayrollNationalHoliday) {
  return {
    id: row.id,
    date: formatIsoDate(row.date),
    name: row.name,
    year: row.year,
    isActive: row.isActive,
  }
}
