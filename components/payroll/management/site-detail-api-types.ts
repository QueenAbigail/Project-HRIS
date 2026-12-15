import type { CutoffOption } from '@/lib/payroll-cutoff'

export type CutoffDayValue = CutoffOption

export interface SiteEmployeeCalculation {
  id: string
  userId: string
  employeeCode: string | null
  name: string
  position: string
  positionId: string | null
  joinDate: string | null
  source: 'auto' | 'edited' | 'excel'
  isNewHire: boolean
  needsHrAction: boolean
  hrActionNote: string | null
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
    adjustmentDeduction?: number
  }
  overtimeSnapshot: {
    hourlyRate?: number
    fixedOtHours?: number
    fixedOtAmount?: number
    holidayOtHours?: number
    holidayOtAmount?: number
    bkoOtHours?: number
    bkoOtAmount?: number
    adjustmentOvertime?: number
  }
}

export interface MasterEarningRule {
  id: string
  name: string
  calculationType: 'fixed_monthly' | 'per_attendance_day' | 'per_shift'
  amount: number
  isTaxable: boolean
}

export interface MasterDeductionRule {
  id: string
  name: string
  type: string
  deductionType: 'percentage' | 'fixed_amount'
  value: number
}

export interface SiteAdjustmentItem {
  id: string
  userId: string
  employeeName: string
  category: 'bonus' | 'overtime' | 'deduction'
  amount: number
  reason: string
  createdAt: string
}

export interface SiteIssueItem {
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

export interface SiteAuditLogItem {
  id: string
  timestamp: string
  actorName: string
  action: string
  summary: string
}

export interface SiteDetailResponse {
  site: {
    id: string
    name: string
    code: string
    cutoffDay: CutoffDayValue
  }
  period: {
    id: string
    monthKey: string
    monthLabel: string
    cutoffRange: string
    cutoffLabel: string
    cutoffDay: CutoffDayValue
    prevCutoffDay: CutoffDayValue
    prevEndDateIso: string | null
    followPrevCutoff: boolean
    status: string
    isLocked: boolean
    lockedBy: string | null
    lockedAt: string | null
  }
  positions: Array<{ id: string; name: string }>
  employees: SiteEmployeeCalculation[]
  siteRules: {
    masterEarnings: MasterEarningRule[]
    earningAssignments: Array<{
      id: string
      earningRuleId: string
      positionId: string | null
      positionName: string | null
    }>
    masterDeductions: MasterDeductionRule[]
    deductionAssignments: Array<{
      id: string
      deductionRuleId: string
      positionId: string | null
      positionName: string | null
    }>
  }
  adjustments: SiteAdjustmentItem[]
  issues: SiteIssueItem[]
  auditLogs: SiteAuditLogItem[]
  needsBackgroundSync?: boolean
  lastSyncedAt?: string | null
}
