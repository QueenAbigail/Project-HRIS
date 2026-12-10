import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import { computePeriodWindow, ensureSitePeriod } from '@/lib/payroll-engine'

const importRowSchema = z.object({
  employeeCode: z.string().optional(),
  name: z.string().optional(),
  effectiveDays: z.number().int().min(0).max(31).optional(),
  presentDays: z.number().int().min(0).max(31).optional(),
  alphaDays: z.number().int().min(0).max(31).optional(),
  baseSalary: z.number().min(0).optional(),
  overtimeEarnings: z.number().min(0).optional(),
  earningsAmount: z.number().min(0).optional(),
  totalDeductions: z.number().min(0).optional(),
})

const importPayloadSchema = z.object({
  monthKey: z.string().optional(),
  rows: z.array(importRowSchema).min(1),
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
    const site = await prisma.site.findUnique({
      where: { id: siteId },
      select: { id: true, code: true, cutoffDay: true },
    })
    if (!site) return NextResponse.json({ error: 'Site not found' }, { status: 404 })

    const window = computePeriodWindow(site.cutoffDay, { monthKey: parsed.data.monthKey })
    const period = await ensureSitePeriod(site.id, window)
    if (period.lockedAt) {
      return NextResponse.json({ error: 'Periode sudah Finalized & Locked. Import Excel diblokir.' }, { status: 409 })
    }

    const siteUsers = await prisma.user.findMany({
      where: { siteId, status: 'ACTIVE' },
      select: { id: true, employeeCode: true, name: true },
    })

    const byCode = new Map(
      siteUsers
        .filter((u) => u.employeeCode)
        .map((u) => [u.employeeCode!.trim().toLowerCase(), u]),
    )
    const byName = new Map(siteUsers.map((u) => [u.name.trim().toLowerCase(), u]))

    let importedCount = 0
    let skippedCount = 0

    for (const row of parsed.data.rows) {
      const matched =
        (row.employeeCode ? byCode.get(row.employeeCode.trim().toLowerCase()) : undefined) ??
        (row.name ? byName.get(row.name.trim().toLowerCase()) : undefined)
      if (!matched) {
        skippedCount += 1
        continue
      }

      const existing = await prisma.payrollCalculation.findUnique({
        where: { userId_payrollPeriodId: { userId: matched.id, payrollPeriodId: period.id } },
      })

      const effectiveDays = row.effectiveDays ?? existing?.effectiveDays ?? 0
      const presentDays = row.presentDays ?? existing?.presentDays ?? 0
      const alphaDays = row.alphaDays ?? existing?.alphaDays ?? 0
      const baseSalary = row.baseSalary ?? Number(existing?.baseSalary ?? 0)
      const positionAllowance = Number(existing?.positionAllowance ?? 0)
      const earningsAmount = row.earningsAmount ?? Number(existing?.earningsAmount ?? 0)
      const overtimeEarnings = row.overtimeEarnings ?? Number(existing?.overtimeEarnings ?? 0)
      const totalDeductions = row.totalDeductions ?? Number(existing?.totalDeductions ?? 0)
      const bonusAmount = Number(existing?.bonusAmount ?? 0)

      const divisor = Math.max(1, effectiveDays)
      const alphaDeduction =
        alphaDays > 0 && baseSalary > 0 ? Math.round((baseSalary / divisor) * alphaDays) : 0
      const grossSalary =
        baseSalary + positionAllowance + earningsAmount + overtimeEarnings + bonusAmount
      const netPay = Math.max(0, grossSalary - alphaDeduction - totalDeductions)

      await prisma.payrollCalculation.upsert({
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

      importedCount += 1
    }

    await prisma.payrollAuditLog.create({
      data: {
        payrollPeriodId: period.id,
        siteId,
        actorId: user.id,
        actorName: user.name,
        action: 'EXCEL_IMPORT',
        summary: `Import Excel/CSV untuk ${site.code}: ${importedCount} karyawan diperbarui (source = excel)${skippedCount > 0 ? `, ${skippedCount} baris tidak cocok` : ''}.`,
      },
    })

    return NextResponse.json({ importedCount, skippedCount })
  } catch (err) {
    console.error('[v0] Failed to import Excel rows:', err)
    return NextResponse.json({ error: 'Failed to import Excel rows' }, { status: 500 })
  }
}
