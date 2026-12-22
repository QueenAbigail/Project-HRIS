import { prisma } from '@/lib/prisma'
import { summarizeSiteWage, todayInJakarta } from '@/lib/salary-base'
import { summarizeRules } from '@/lib/salary-rules'
import { summarizeMasterEarnings } from '@/lib/payroll-earnings'
import { serializeOvertimeRule } from '@/lib/overtime-rules'
import { serializeHoliday } from '@/lib/national-holidays'
import { serializeDeductionRule } from '@/lib/deduction-rules'
import type {
  MasterEarningsResponse,
  PositionSalaryResponse,
  SalaryBaseResponse,
} from '@/components/payroll/salary/types'
import type {
  NationalHolidaysResponse,
  OvertimeRulesResponse,
} from '@/components/payroll/overtime/types'
import type { DeductionRulesResponse } from '@/components/payroll/deduction/types'

export async function getSalaryBaseData(): Promise<SalaryBaseResponse> {
  const today = todayInJakarta()
  const sites = await prisma.site.findMany({
    orderBy: { name: 'asc' },
    select: { id: true, name: true, code: true, salaryBases: true },
  })
  return {
    today,
    sites: sites.map((site) => summarizeSiteWage(site, today)),
  }
}

export async function getSalaryRulesData(): Promise<PositionSalaryResponse> {
  const today = todayInJakarta()
  const [sites, masterPositions, rules, headcount] = await Promise.all([
    prisma.site.findMany({
      orderBy: { name: 'asc' },
      select: { id: true, name: true, code: true, salaryBases: true },
    }),
    prisma.masterData.findMany({ where: { category: 'position' }, orderBy: { value: 'asc' } }),
    prisma.salaryRule.findMany(),
    prisma.user.groupBy({
      by: ['siteId', 'positionId'],
      where: { status: 'ACTIVE', positionId: { not: null } },
      _count: { _all: true },
    }),
  ])

  const nameById = new Map(masterPositions.map((p) => [p.id, p.value]))
  const employeesBySite = new Map<string, Map<string, number>>()
  for (const row of headcount) {
    const positionId = row.positionId
    if (!positionId) continue
    const counts = employeesBySite.get(row.siteId) ?? new Map<string, number>()
    counts.set(positionId, (counts.get(positionId) ?? 0) + row._count._all)
    employeesBySite.set(row.siteId, counts)
  }

  const result = sites.map((site) => {
    const wage = summarizeSiteWage(site, today)
    const siteBaseSalary = wage.current?.minimumWage ?? null
    const counts = employeesBySite.get(site.id) ?? new Map<string, number>()
    const siteRules = rules.filter((r) => r.siteId === site.id)

    const positionIds = new Set<string>([...counts.keys(), ...siteRules.map((r) => r.positionId)])
    const positionRows = [...positionIds]
      .filter((id) => nameById.has(id))
      .map((positionId) => ({
        positionId,
        positionName: nameById.get(positionId)!,
        employeeCount: counts.get(positionId) ?? 0,
        ...summarizeRules(
          siteRules.filter((r) => r.positionId === positionId),
          today,
          siteBaseSalary,
          wage.scheduled,
        ),
      }))
      .sort((a, b) => a.positionName.localeCompare(b.positionName))

    return {
      siteId: site.id,
      siteName: site.name,
      siteCode: site.code,
      minimumWage: siteBaseSalary,
      rows: positionRows,
    }
  })

  return {
    today,
    sites: result,
    positions: masterPositions.filter((p) => p.isActive).map((p) => ({ id: p.id, name: p.value })),
  }
}

export async function getPayrollEarningsData(): Promise<MasterEarningsResponse> {
  const today = todayInJakarta()
  const rows = await prisma.payrollEarning.findMany({
    orderBy: [{ name: 'asc' }, { effectiveFrom: 'asc' }],
  })
  return {
    rules: summarizeMasterEarnings(rows, today) as MasterEarningsResponse['rules'],
  }
}

export async function getManageSalaryPreload(): Promise<{
  positionData: PositionSalaryResponse
  baseData: SalaryBaseResponse
  earningsData: MasterEarningsResponse
}> {
  const today = todayInJakarta()
  const [sites, masterPositions, rules, headcount, earningRows] = await Promise.all([
    prisma.site.findMany({
      orderBy: { name: 'asc' },
      select: { id: true, name: true, code: true, salaryBases: true },
    }),
    prisma.masterData.findMany({ where: { category: 'position' }, orderBy: { value: 'asc' } }),
    prisma.salaryRule.findMany(),
    prisma.user.groupBy({
      by: ['siteId', 'positionId'],
      where: { status: 'ACTIVE', positionId: { not: null } },
      _count: { _all: true },
    }),
    prisma.payrollEarning.findMany({
      orderBy: [{ name: 'asc' }, { effectiveFrom: 'asc' }],
    }),
  ])

  const nameById = new Map(masterPositions.map((p) => [p.id, p.value]))
  const employeesBySite = new Map<string, Map<string, number>>()
  for (const row of headcount) {
    const positionId = row.positionId
    if (!positionId) continue
    const counts = employeesBySite.get(row.siteId) ?? new Map<string, number>()
    counts.set(positionId, (counts.get(positionId) ?? 0) + row._count._all)
    employeesBySite.set(row.siteId, counts)
  }

  const baseSites = sites.map((site) => summarizeSiteWage(site, today))
  const wageBySiteId = new Map(baseSites.map((w) => [w.siteId, w]))

  const positionSites = sites.map((site) => {
    const wage = wageBySiteId.get(site.id)!
    const siteBaseSalary = wage.current?.minimumWage ?? null
    const counts = employeesBySite.get(site.id) ?? new Map<string, number>()
    const siteRules = rules.filter((r) => r.siteId === site.id)

    const positionIds = new Set<string>([...counts.keys(), ...siteRules.map((r) => r.positionId)])
    const positionRows = [...positionIds]
      .filter((id) => nameById.has(id))
      .map((positionId) => ({
        positionId,
        positionName: nameById.get(positionId)!,
        employeeCount: counts.get(positionId) ?? 0,
        ...summarizeRules(
          siteRules.filter((r) => r.positionId === positionId),
          today,
          siteBaseSalary,
          wage.scheduled,
        ),
      }))
      .sort((a, b) => a.positionName.localeCompare(b.positionName))

    return {
      siteId: site.id,
      siteName: site.name,
      siteCode: site.code,
      minimumWage: siteBaseSalary,
      rows: positionRows,
    }
  })

  return {
    positionData: {
      today,
      sites: positionSites,
      positions: masterPositions.filter((p) => p.isActive).map((p) => ({ id: p.id, name: p.value })),
    },
    baseData: {
      today,
      sites: baseSites,
    },
    earningsData: {
      rules: summarizeMasterEarnings(earningRows, today) as MasterEarningsResponse['rules'],
    },
  }
}

export async function getOvertimeRulesData(): Promise<OvertimeRulesResponse> {
  const rules = await prisma.overtimeRule.findMany({ orderBy: [{ type: 'asc' }, { hour: 'asc' }] })
  return {
    rules: rules.map(serializeOvertimeRule) as OvertimeRulesResponse['rules'],
  }
}

export async function getNationalHolidaysData(yearFilter?: number): Promise<NationalHolidaysResponse> {
  const holidays = await prisma.payrollNationalHoliday.findMany({
    where: yearFilter !== undefined ? { year: yearFilter } : undefined,
    orderBy: [{ date: 'asc' }],
  })
  return {
    holidays: holidays.map(serializeHoliday),
  }
}

export async function getDeductionRulesData(): Promise<DeductionRulesResponse> {
  const rules = await prisma.deductionRule.findMany({ orderBy: [{ type: 'asc' }, { name: 'asc' }] })
  return {
    rules: rules.map(serializeDeductionRule) as DeductionRulesResponse['rules'],
  }
}
