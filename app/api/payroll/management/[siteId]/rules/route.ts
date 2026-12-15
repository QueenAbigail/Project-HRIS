import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import {
  isValidMonthKey,
  loadExternalSyncInputs,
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
    const { kind, ruleId, enabled, positionId } = parsed.data

    const [site, rule] = await Promise.all([
      prisma.site.findUnique({
        where: { id: siteId },
        select: { id: true, name: true, code: true, cutoffDay: true, timezone: true },
      }),
      kind === 'earning'
        ? prisma.payrollEarning.findUnique({
            where: { id: ruleId },
            select: { id: true, name: true },
          })
        : prisma.deductionRule.findUnique({
            where: { id: ruleId },
            select: { id: true, name: true },
          }),
    ])
    if (!site) return NextResponse.json({ error: 'Site not found' }, { status: 404 })
    if (!rule) {
      return NextResponse.json(
        { error: kind === 'earning' ? 'Earning rule not found' : 'Deduction rule not found' },
        { status: 404 },
      )
    }

    const window = await resolveSitePeriodWindow(site.id, site.cutoffDay, {
      monthKey: parsed.data.monthKey,
    })

    // Preload external read-only datasets in parallel outside the interactive transaction
    const preloadedExternal = await loadExternalSyncInputs(site.id, window, prisma)

    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM sites WHERE id = ${siteId} FOR UPDATE`

      const period = await tx.payrollPeriod.findUnique({
        where: { siteId_month: { siteId, month: window.monthDate } },
        select: { id: true, lockedAt: true },
      })
      if (period?.lockedAt) {
        throw new Error('LOCKED')
      }

      if (kind === 'earning') {
        if (enabled) {
          const existing = await tx.payrollEarningAssignment.findFirst({
            where: { siteId, earningRuleId: ruleId },
            select: { id: true },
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
        preloadedExternal,
        preloadedSite: site,
        preloadedWindow: window,
        skipSiteLock: true,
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
