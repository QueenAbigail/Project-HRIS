export type OvertimeType = 'overtime_weekly' | 'regular_backup' | 'national_holiday'

export interface OvertimeRule {
  id: string
  type: OvertimeType
  hour: number
  multiplier: number
  description: string
  status: 'active' | 'inactive'
}

export interface OvertimeRulesResponse {
  rules: OvertimeRule[]
}

export interface OvertimeRuleFormValues {
  type: OvertimeType
  hour: string
  multiplier: string
  description: string
  status: 'active' | 'inactive'
}

export interface NationalHoliday {
  id: string
  date: string
  name: string
  year: number
  isActive: boolean
}

export interface NationalHolidaysResponse {
  holidays: NationalHoliday[]
}

export const overtimeTypeGroups: { id: OvertimeType; name: string; description?: string }[] = [
  {
    id: 'overtime_weekly',
    name: 'Fixed OT',
  },
  {
    id: 'regular_backup',
    name: 'OT Replacement (BKO)',
  },
  {
    id: 'national_holiday',
    name: 'OT at National Holiday',
  },
]
