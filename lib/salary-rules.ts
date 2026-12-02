import { z } from 'zod'
import type { SalaryRule } from '@prisma/client'
import { firstOfMonth, fromDbDate } from '@/lib/salary-base'

export const salaryRuleInputSchema = z.object({
  siteId: z.string().min(1, 'Site is required'),
  positionId: z.string().min(1, 'Position is required'),
  positionAllowance: z
    .number()
    .finite()
    .int('Position allowance must be a whole number')
    .min(0, 'Position allowance cannot be negative')
    .max(1_000_000_000, 'Position allowance is too large'),
  customBaseSalary: z
    .number()
    .finite()
    .int('Base salary must be a whole number')
    .min(1, 'Base salary must be greater than 0')
    .max(1_000_000_000, 'Base salary is too large')
    .nullable()
    .optional(),
})

const toRecord = (rule: SalaryRule, siteBaseSalary: number | null) => {
  const isCustomBase = rule.salaryBaseId === null
  return {
    id: rule.id,
    baseSalary: isCustomBase ? Number(rule.minimumWage) : (siteBaseSalary ?? Number(rule.minimumWage)),
    isCustomBase,
    positionAllowance: Number(rule.positionAllowance),
    effectiveDate: fromDbDate(rule.effectiveDate),
  }
}

export function summarizeRules(
  rules: SalaryRule[],
  today: string,
  siteBaseSalary: number | null,
  scheduledSiteWage?: { minimumWage: number; effectiveDate: string } | null,
) {
  const sorted = [...rules].sort((a, b) => a.effectiveDate.getTime() - b.effectiveDate.getTime())

  let current: SalaryRule | null = null
  let scheduled: SalaryRule | null = null
  for (const rule of sorted) {
    if (fromDbDate(rule.effectiveDate) <= today) current = rule
    else if (!scheduled) scheduled = rule
  }

  const scheduledBaseSalary = scheduled
    ? scheduledSiteWage && scheduledSiteWage.effectiveDate <= fromDbDate(scheduled.effectiveDate)
      ? scheduledSiteWage.minimumWage
      : Number(scheduled.minimumWage)
    : null

  // A position's first allowance applies immediately; later changes start the month after.
  return {
    current: current ? toRecord(current, siteBaseSalary) : null,
    scheduled: scheduled ? toRecord(scheduled, scheduledBaseSalary) : null,
    pendingEffectiveDate: firstOfMonth(today, current ? 1 : 0),
  }
}
