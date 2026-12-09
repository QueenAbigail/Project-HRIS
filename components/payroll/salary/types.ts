export interface WageRecord {
  id: string
  minimumWage: number
  effectiveDate: string
}

export interface SiteWage {
  siteId: string
  siteName: string
  siteCode: string
  current: WageRecord | null
  scheduled: WageRecord | null
  pendingEffectiveDate: string
}

export interface SalaryBaseResponse {
  today: string
  sites: SiteWage[]
}

export interface AllowanceRecord {
  id: string
  baseSalary: number
  isCustomBase: boolean
  positionAllowance: number
  effectiveDate: string
}

export interface PositionRow {
  positionId: string
  positionName: string
  employeeCount: number
  current: AllowanceRecord | null
  scheduled: AllowanceRecord | null
  pendingEffectiveDate: string
}

export interface SitePositions {
  siteId: string
  siteName: string
  siteCode: string
  minimumWage: number | null
  rows: PositionRow[]
}

export interface PositionSalaryResponse {
  today: string
  sites: SitePositions[]
  positions: { id: string; name: string }[]
}

export type EarningCalculationType = 'fixed_monthly' | 'per_attendance_day' | 'per_shift'
export type EarningRuleStatus = 'active' | 'inactive'

export interface MasterEarningRule {
  id: string
  name: string
  calculationType: EarningCalculationType
  amount: number
  isTaxable: boolean
  status: EarningRuleStatus
}

export interface MasterEarningFormValues {
  name: string
  calculationType: EarningCalculationType
  amount: string
  isTaxable: boolean
  status: EarningRuleStatus
}

export interface MasterEarningsResponse {
  rules: MasterEarningRule[]
}

export function formatRupiah(value: number) {
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(value)
}

export function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${value}T00:00:00Z`),
  )
}
