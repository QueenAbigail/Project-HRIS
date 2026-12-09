export type DeductionType = 'tax' | 'insurance' | 'health' | 'pension' | 'special'
export type DeductionCalculationType = 'percentage' | 'fixed_amount'
export type RuleStatus = 'active' | 'inactive'

export interface DeductionRule {
  id: string
  name: string
  type: DeductionType
  deductionType: DeductionCalculationType
  value: number
  status: RuleStatus
}

export interface DeductionRulesResponse {
  rules: DeductionRule[]
}

export interface DeductionRuleFormValues {
  name: string
  type: DeductionType
  deductionType: DeductionCalculationType
  value: string
  status: RuleStatus
}

export const deductionTypeGroups: {
  id: DeductionType
  name: string
  description: string
}[] = [
  { id: 'tax', name: 'Tax', description: 'Income & statutory tax' },
  { id: 'insurance', name: 'Social Insurance', description: 'Employment protection (JKK, JKM)' },
  { id: 'health', name: 'Health Insurance', description: 'Medical & BPJS Kesehatan' },
  { id: 'pension', name: 'Pension', description: 'Retirement & old-age savings (JHT, JP)' },
  { id: 'special', name: 'Special', description: 'Cooperative, loan, or custom deductions' },
]

export interface SiteOption {
  id: string
  name: string
  code: string
}

export const ALL_SCOPE = 'ALL'

export interface DeductionAssignment {
  id: string
  deductionRuleId: string
  siteId: string
  site: SiteOption
}

export interface DeductionAssignmentsResponse {
  assignments: DeductionAssignment[]
  sites: SiteOption[]
}

export interface DeductionRulesResponseWithAssignments extends DeductionRulesResponse {
  assignments: DeductionAssignment[]
  sites: SiteOption[]
}

export interface DeductionAssignmentInput {
  deductionRuleId: string
  siteIds: string[]
}
