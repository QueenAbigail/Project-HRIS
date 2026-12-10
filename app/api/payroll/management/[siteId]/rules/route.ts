import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import { computePeriodWindow, syncSitePayrollCalculations } from '@/lib/payroll-engine'

const toggleRuleSchema = z.object({
  kind: z.enum(['earning', 'deduction']),
  ruleId: z.string().min(1),
  enabled: z.boolean(),
  positionId: z.string().nullable().optional(),
  monthKey: z.string().optional(),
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
  const parsed = toggleRuleSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid input' }, { status: 400 })
  }

  try {
    const site = await prisma.site.findUnique({
      where: { id: siteId },
      select: { id: true, code: true, cutoffDay: true },
    })
    if (!site) return NextResponse.json({ error: 'Site not found' }, { status: 404 })

    const window = computePeriodWindow(site.cutoffDay, { monthKey: parsed.data.monthKey })
    const period = await prisma.payrollPeriod.findUnique({
      where: { siteId_month: { siteId, month: window.monthDate } },
      select: { id: true, lockedAt: true },
    })
    if (period?.lockedAt) {
      return NextResponse.json(
        { error: 'Periode sudah Finalized & Locked. Pengaturan rule site tidak dapat diubah.' },
        { status: 409 },
      )
    }

    const { kind, ruleId, enabled, positionId } = parsed.data

    if (kind === 'earning') {
      const rule = await prisma.payrollEarning.findUnique({
        where: { id: ruleId },
        select: { id: true, name: true },
      })
      if (!rule) return NextResponse.json({ error: 'Earning rule not found' }, { status: 404 })

      if (enabled) {
        const existing = await prisma.payrollEarningAssignment.findFirst({
          where: { siteId, earningRuleId: ruleId },
        })
        if (existing) {
          await prisma.payrollEarningAssignment.update({
            where: { id: existing.id },
            data: { positionId: positionId ?? null },
          })
        } else {
          await prisma.payrollEarningAssignment.create({
            data: {
              siteId,
              earningRuleId: ruleId,
              positionId: positionId ?? null,
            },
          })
        }
      } else {
        await prisma.payrollEarningAssignment.deleteMany({
          where: { siteId, earningRuleId: ruleId },
        })
      }

      await prisma.payrollAuditLog.create({
        data: {
          payrollPeriodId: period?.id ?? null,
          siteId,
          actorId: user.id,
          actorName: user.name,
          action: 'UPDATE_SITE_RULE',
          summary: `${enabled ? 'Mengaktifkan' : 'Menonaktifkan'} Earning "${rule.name}" di site ${site.code}.`,
        },
      })
    } else {
      const rule = await prisma.deductionRule.findUnique({
        where: { id: ruleId },
        select: { id: true, name: true },
      })
      if (!rule) return NextResponse.json({ error: 'Deduction rule not found' }, { status: 404 })

      if (enabled) {
        await prisma.deductionRuleSiteAssignment.upsert({
          where: { deductionRuleId_siteId: { deductionRuleId: ruleId, siteId } },
          create: { deductionRuleId: ruleId, siteId },
          update: {},
        })
      } else {
        await prisma.deductionRuleSiteAssignment.deleteMany({
          where: { siteId, deductionRuleId: ruleId },
        })
      }

      await prisma.payrollAuditLog.create({
        data: {
          payrollPeriodId: period?.id ?? null,
          siteId,
          actorId: user.id,
          actorName: user.name,
          action: 'UPDATE_SITE_RULE',
          summary: `${enabled ? 'Mengaktifkan' : 'Menonaktifkan'} Deduction "${rule.name}" di site ${site.code}.`,
        },
      })
    }

    await syncSitePayrollCalculations({
      siteId,
      monthKey: window.monthKey,
      actorId: user.id,
      actorName: user.name,
    })

    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[v0] Failed to update site rule:', err)
    return NextResponse.json({ error: 'Failed to update site rule' }, { status: 500 })
  }
}
