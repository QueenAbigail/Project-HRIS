import { z } from 'zod'
import type { EarningCalculationType, PayrollEarning } from '@prisma/client'
import { fromDbDate } from '@/lib/salary-base'

export const EARNING_CALCULATION_TYPES = ['fixed_monthly', 'per_attendance_day', 'per_shift'] as const

export const EARNING_CALCULATION_LABELS: Record<EarningCalculationType, string> = {
  fixed_monthly: 'Fixed Monthly',
  per_attendance_day: 'Per Attendance Day',
  per_shift: 'Per Shift',
}

export const EARNING_UNIT_LABELS: Record<EarningCalculationType, string> = {
  fixed_monthly: '/ month',
  per_attendance_day: '/ day',
  per_shift: '/ shift',
}

export const earningCalculationGroups: {
  id: EarningCalculationType
  name: string
}[] = [
  { id: 'fixed_monthly', name: 'Fixed Monthly' },
  { id: 'per_attendance_day', name: 'Per Attendance Day' },
  { id: 'per_shift', name: 'Per Shift' },
]

export const payrollEarningInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Earning name is required')
    .max(80, 'Earning name is too long'),
  calculationType: z.enum(EARNING_CALCULATION_TYPES),
  amount: z
    .number()
    .finite()
    .int('Amount must be a whole number')
    .min(0, 'Amount cannot be negative')
    .max(1_000_000_000, 'Amount is too large'),
  isTaxable: z.boolean().default(true),
  status: z.enum(['active', 'inactive']).default('active'),
})

export interface MasterEarningRuleDTO {
  id: string
  name: string
  calculationType: EarningCalculationType
  amount: number
  isTaxable: boolean
  status: 'active' | 'inactive'
}

export function serializeMasterEarning(row: PayrollEarning): MasterEarningRuleDTO {
  return {
    id: row.id,
    name: row.name,
    calculationType: row.calculationType,
    amount: Number(row.amount),
    isTaxable: row.isTaxable,
    status: row.status === 'inactive' ? 'inactive' : 'active',
  }
}

export function summarizeMasterEarnings(rows: PayrollEarning[], today: string): MasterEarningRuleDTO[] {
  const buckets = new Map<string, PayrollEarning[]>()

  for (const row of rows) {
    const key = row.name.trim().toLowerCase()
    const list = buckets.get(key) ?? []
    list.push(row)
    buckets.set(key, list)
  }

  const calculationOrder = new Map(EARNING_CALCULATION_TYPES.map((type, idx) => [type, idx]))

  return [...buckets.values()]
    .map((groupRows) => {
      const sorted = [...groupRows].sort((a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime())
      let current: PayrollEarning | null = null
      for (const row of sorted) {
        if (fromDbDate(row.effectiveFrom) <= today) current = row
      }
      const representative = current ?? sorted[sorted.length - 1]
      return serializeMasterEarning(representative)
    })
    .sort((a, b) => {
      const calcDiff =
        (calculationOrder.get(a.calculationType) ?? 99) -
        (calculationOrder.get(b.calculationType) ?? 99)
      if (calcDiff !== 0) return calcDiff
      if (a.status !== b.status) return a.status === 'active' ? -1 : 1
      return a.name.localeCompare(b.name)
    })
}
