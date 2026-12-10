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
}[] = [
  { id: 'tax', name: 'Tax' },
  { id: 'insurance', name: 'Social Insurance' },
  { id: 'health', name: 'Health Insurance' },
  { id: 'pension', name: 'Pension' },
  { id: 'special', name: 'Special' },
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
