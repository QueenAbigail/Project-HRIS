import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import {
  isValidMonthKey,
  resolveSitePeriodWindow,
  syncSitePayrollCalculations,
} from '@/lib/payroll-engine'

const toggleRuleSchema = z.object({
  kind: z.enum(['earning', 'deduction']),
  ruleId: z.string().min(1),
  positionId: z.string().min(1).nullable().optional(),
  enabled: z.boolean(),
  monthKey: z.string().refine(isValidMonthKey, 'Invalid monthKey').optional(),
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

    const window = await resolveSitePeriodWindow(site.id, site.cutoffDay, {
      monthKey: parsed.data.monthKey,
    })
    const { kind, ruleId, enabled, positionId } = parsed.data

    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM sites WHERE id = ${siteId} FOR UPDATE`

      const lockedPeriod = await tx.payrollPeriod.findFirst({
        where: { siteId, month: window.monthDate, lockedAt: { not: null } },
        select: { id: true },
      })
      if (lockedPeriod) {
        throw new Error('LOCKED')
      }

      const period = await tx.payrollPeriod.findUnique({
        where: { siteId_month: { siteId, month: window.monthDate } },
        select: { id: true },
      })
      if (period) {
        const claimed = await tx.payrollPeriod.updateMany({
          where: { id: period.id, lockedAt: null },
          data: { updatedAt: new Date() },
        })
        if (claimed.count === 0) throw new Error('LOCKED')
      }

      if (kind === 'earning') {
        const rule = await tx.payrollEarning.findUnique({
          where: { id: ruleId },
          select: { id: true, name: true },
        })
        if (!rule) throw new Error('EARNING_NOT_FOUND')

        if (enabled) {
          const existing = await tx.payrollEarningAssignment.findFirst({
            where: { siteId, earningRuleId: ruleId },
          })
          if (existing) {
            await tx.payrollEarningAssignment.update({
              where: { id: existing.id },
              data: { positionId: positionId ?? null },
            })
          } else {
            await tx.payrollEarningAssignment.create({
              data: {
                siteId,
                earningRuleId: ruleId,
                positionId: positionId ?? null,
              },
            })
          }
        } else {
          await tx.payrollEarningAssignment.deleteMany({
            where: { siteId, earningRuleId: ruleId },
          })
        }

        await tx.payrollAuditLog.create({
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
        const rule = await tx.deductionRule.findUnique({
          where: { id: ruleId },
          select: { id: true, name: true },
        })
        if (!rule) throw new Error('DEDUCTION_NOT_FOUND')

        if (enabled) {
          await tx.deductionRuleSiteAssignment.upsert({
            where: { deductionRuleId_siteId: { deductionRuleId: ruleId, siteId } },
            create: { deductionRuleId: ruleId, siteId },
            update: {},
          })
        } else {
          await tx.deductionRuleSiteAssignment.deleteMany({
            where: { siteId, deductionRuleId: ruleId },
          })
        }

        await tx.payrollAuditLog.create({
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
        tx,
      })
    }, { timeout: 30000 })

    return NextResponse.json({ ok: true })
  } catch (err) {
    if (err instanceof Error) {
      if (err.message === 'LOCKED' || err.message.includes('Finalized & Locked')) {
        return NextResponse.json(
          { error: 'Periode sudah Finalized & Locked. Pengaturan rule site tidak dapat diubah.' },
          { status: 409 },
        )
      }
      if (err.message === 'EARNING_NOT_FOUND') {
        return NextResponse.json({ error: 'Earning rule not found' }, { status: 404 })
      }
      if (err.message === 'DEDUCTION_NOT_FOUND') {
        return NextResponse.json({ error: 'Deduction rule not found' }, { status: 404 })
      }
    }
    console.error('[v0] Failed to update site rule:', err)
    return NextResponse.json({ error: 'Failed to update site rule' }, { status: 500 })
  }
}
