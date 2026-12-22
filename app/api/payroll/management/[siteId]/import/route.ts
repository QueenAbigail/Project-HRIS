import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import { ensureSitePeriod, isValidMonthKey, resolveSitePeriodWindow } from '@/lib/payroll-engine'

const MAX_MONEY = 999_999_999_999.99

const importRowSchema = z.object({
  employeeCode: z.string().optional(),
  name: z.string().optional(),
  effectiveDays: z.number().int().min(0).max(62).optional(),
  presentDays: z.number().int().min(0).max(62).optional(),
  alphaDays: z.number().int().min(0).max(62).optional(),
  baseSalary: z.number().finite().min(0).max(MAX_MONEY).optional(),
  overtimeEarnings: z.number().finite().min(0).max(MAX_MONEY).optional(),
  earningsAmount: z.number().finite().min(0).max(MAX_MONEY).optional(),
  totalDeductions: z.number().finite().min(0).max(MAX_MONEY).optional(),
})

function roundMoney(value: number): number {
  return Math.round(value)
}

const importPayloadSchema = z.object({
  monthKey: z.string().refine(isValidMonthKey, 'Invalid monthKey').optional(),
  strategy: z.enum(['keep_edited', 'overwrite_all']).default('keep_edited'),
  rows: z.array(importRowSchema).min(1).max(1000),
})

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ siteId: string }> },
) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!canManagePayroll(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { siteId } = await context.params
  const parsed = importPayloadSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Format data import tidak valid' }, { status: 400 })
  }

  try {
    const { importedCount, preservedCount, skippedCount } = await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT id FROM sites WHERE id = ${siteId} FOR UPDATE`

        const site = await tx.site.findUnique({
          where: { id: siteId },
          select: { id: true, code: true, cutoffDay: true },
        })
        if (!site) throw new Error('SITE_NOT_FOUND')

        const window = await resolveSitePeriodWindow(site.id, site.cutoffDay, {
          monthKey: parsed.data.monthKey,
          db: tx,
        })
        const period = await ensureSitePeriod(site.id, window, tx)

        await tx.$executeRaw`SELECT id FROM payroll_periods WHERE id = ${period.id} FOR UPDATE`
        const claimed = await tx.payrollPeriod.updateMany({
          where: { id: period.id, lockedAt: null },
          data: { updatedAt: new Date() },
        })
        if (claimed.count === 0) throw new Error('LOCKED')

        const [siteUsers, salaryBase, salaryRules, periodBonuses] = await Promise.all([
          tx.user.findMany({
            where: { siteId, status: 'ACTIVE' },
            select: { id: true, employeeCode: true, name: true, positionId: true },
          }),
          tx.salaryBase.findFirst({
            where: { siteId, effectiveDate: { lte: window.endDate } },
            orderBy: { effectiveDate: 'desc' },
            select: { id: true, minimumWage: true },
          }),
          tx.salaryRule.findMany({
            where: {
              siteId,
              status: 'active',
              effectiveDate: { lte: window.endDate },
              OR: [{ endDate: null }, { endDate: { gte: window.startDate } }],
            },
            orderBy: { effectiveDate: 'desc' },
          }),
          tx.payrollBonus.findMany({
            where: {
              payrollPeriodId: period.id,
              status: { in: ['approved', 'included_in_payroll'] },
            },
          }),
        ])

        const byCode = new Map(
          siteUsers
            .filter((u) => u.employeeCode)
            .map((u) => [u.employeeCode!.trim().toLowerCase(), u]),
        )
        const nameCounts = new Map<string, number>()
        for (const u of siteUsers) {
          const k = u.name.trim().toLowerCase()
          nameCounts.set(k, (nameCounts.get(k) ?? 0) + 1)
        }
        const byName = new Map(
          siteUsers
            .filter((u) => nameCounts.get(u.name.trim().toLowerCase()) === 1)
            .map((u) => [u.name.trim().toLowerCase(), u]),
        )

        const bonusSumByUser = new Map<string, number>()
        const overtimeAdjByUser = new Map<string, number>()
        const deductionAdjByUser = new Map<string, number>()
        for (const b of periodBonuses) {
          const cat = (b.notes ?? 'bonus').toLowerCase()
          const amt = Number(b.amount)
          if (cat === 'overtime') {
            overtimeAdjByUser.set(b.userId, (overtimeAdjByUser.get(b.userId) ?? 0) + amt)
          } else if (cat === 'deduction') {
            deductionAdjByUser.set(b.userId, (deductionAdjByUser.get(b.userId) ?? 0) + Math.abs(amt))
          } else {
            bonusSumByUser.set(b.userId, (bonusSumByUser.get(b.userId) ?? 0) + amt)
          }
        }

        let imported = 0
        let preserved = 0
        let skipped = 0
        const seenUserIds = new Set<string>()

        for (const row of parsed.data.rows) {
          const trimmedCode = row.employeeCode?.trim().toLowerCase()
          const matched = trimmedCode
            ? byCode.get(trimmedCode)
            : row.name
              ? byName.get(row.name.trim().toLowerCase())
              : undefined
          if (!matched || seenUserIds.has(matched.id)) {
            skipped += 1
            continue
          }
          seenUserIds.add(matched.id)

          const existing = await tx.payrollCalculation.findUnique({
            where: { userId_payrollPeriodId: { userId: matched.id, payrollPeriodId: period.id } },
          })

          if (parsed.data.strategy === 'keep_edited' && existing?.source === 'edited') {
            preserved += 1
            continue
          }

          const matchedRule =
            salaryRules.find((r) => r.positionId === matched.positionId) ??
            salaryRules.find((r) => !r.positionId)

          const effectiveDays = row.effectiveDays ?? existing?.effectiveDays ?? 26
          const presentDays = row.presentDays ?? existing?.presentDays ?? 0
          const alphaDays = row.alphaDays ?? existing?.alphaDays ?? 0
          const resolvedRuleBase = matchedRule
            ? matchedRule.salaryBaseId !== null && salaryBase
              ? Number(salaryBase.minimumWage)
              : Number(matchedRule.minimumWage) > 0
                ? Number(matchedRule.minimumWage)
                : Math.max(0, Number(matchedRule.baseSalary) - Number(matchedRule.positionAllowance))
            : salaryBase
              ? Number(salaryBase.minimumWage)
              : 0
          const baseSalary = roundMoney(
            row.baseSalary ??
              (existing ? Number(existing.baseSalary) : resolvedRuleBase),
          )
          const positionAllowance = roundMoney(
            existing
              ? Number(existing.positionAllowance)
              : matchedRule
                ? Number(matchedRule.positionAllowance)
                : 0,
          )
          const earningsAmount = roundMoney(row.earningsAmount ?? Number(existing?.earningsAmount ?? 0))
          const overtimeEarnings = roundMoney(
            row.overtimeEarnings ??
              (existing ? Number(existing.overtimeEarnings) : overtimeAdjByUser.get(matched.id) ?? 0),
          )
          const totalDeductions = roundMoney(
            row.totalDeductions ??
              (existing ? Number(existing.totalDeductions) : deductionAdjByUser.get(matched.id) ?? 0),
          )
          const bonusAmount = roundMoney(
            existing ? Number(existing.bonusAmount) : bonusSumByUser.get(matched.id) ?? 0,
          )

          const alphaDeduction =
            effectiveDays > 0 && alphaDays > 0 && baseSalary > 0
              ? Math.round((baseSalary / effectiveDays) * alphaDays)
              : 0
          const grossSalary =
            baseSalary + positionAllowance + earningsAmount + overtimeEarnings + bonusAmount
          const netPay = Math.max(0, grossSalary - alphaDeduction - totalDeductions)

          await tx.payrollCalculation.upsert({
            where: { userId_payrollPeriodId: { userId: matched.id, payrollPeriodId: period.id } },
            create: {
              userId: matched.id,
              payrollPeriodId: period.id,
              effectiveDays,
              presentDays,
              alphaDays,
              alphaDeduction,
              baseSalary,
              positionAllowance,
              earningsAmount,
              overtimeEarnings,
              bonusAmount,
              totalDeductions,
              grossSalary,
              netPay,
              source: 'excel',
              needsHrAction: false,
              hrActionNote: 'Imported from Excel/CSV',
            },
            update: {
              effectiveDays,
              presentDays,
              alphaDays,
              alphaDeduction,
              baseSalary,
              earningsAmount,
              overtimeEarnings,
              totalDeductions,
              grossSalary,
              netPay,
              source: 'excel',
              needsHrAction: false,
              hrActionNote: 'Imported from Excel/CSV',
            },
          })

          imported += 1
        }

        await tx.payrollAuditLog.create({
          data: {
            payrollPeriodId: period.id,
            siteId,
            actorId: user.id,
            actorName: user.name,
            action: 'EXCEL_IMPORT',
            summary: `Import Excel/CSV (${parsed.data.strategy === 'keep_edited' ? 'Pertahankan Edit Manual' : 'Timpa Semua'}) untuk ${site.code}: ${imported} karyawan diperbarui${preserved > 0 ? `, ${preserved} edit manual dipertahankan` : ''}${skipped > 0 ? `, ${skipped} baris tidak cocok` : ''}.`,
          },
        })

        return { importedCount: imported, preservedCount: preserved, skippedCount: skipped }
      },
      { timeout: 30000 },
    )

    return NextResponse.json({ importedCount, preservedCount, skippedCount })
  } catch (err) {
    if (err instanceof Error && err.message === 'SITE_NOT_FOUND') {
      return NextResponse.json({ error: 'Site not found' }, { status: 404 })
    }
    if (err instanceof Error && err.message === 'LOCKED') {
      return NextResponse.json(
        { error: 'Periode sudah Finalized & Locked. Import Excel diblokir.' },
        { status: 409 },
      )
    }
    console.error('[v0] Failed to import Excel rows:', err)
    return NextResponse.json({ error: 'Failed to import Excel rows' }, { status: 500 })
  }
}
