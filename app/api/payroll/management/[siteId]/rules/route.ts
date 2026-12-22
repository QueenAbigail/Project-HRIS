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
  positionIds: z.array(z.string().min(1)).nullable().optional(),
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
    const { kind, ruleId, enabled, positionId, positionIds } = parsed.data

    // Normalize target positions: null = Semua Jabatan, string[] = specific positions
    let targetPositionIds: string[] | null = null
    if (enabled) {
      if (positionIds !== undefined) {
        if (positionIds === null) {
          targetPositionIds = null
        } else {
          const uniqueIds = Array.from(new Set(positionIds))
          if (uniqueIds.length === 0) {
            return NextResponse.json(
              { error: 'Pilih minimal 1 jabatan atau Semua Jabatan.' },
              { status: 400 },
            )
          }
          targetPositionIds = uniqueIds
        }
      } else if (positionId !== undefined) {
        targetPositionIds = positionId === null ? null : [positionId]
      }
    }

    const [site, rule, validPositions] = await Promise.all([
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
      targetPositionIds && targetPositionIds.length > 0
        ? prisma.masterData.findMany({
            where: { id: { in: targetPositionIds }, category: 'position' },
            select: { id: true, value: true },
          })
        : Promise.resolve([]),
    ])

    if (!site) return NextResponse.json({ error: 'Site not found' }, { status: 404 })
    if (!rule) {
      return NextResponse.json(
        { error: kind === 'earning' ? 'Earning rule not found' : 'Deduction rule not found' },
        { status: 404 },
      )
    }
    if (targetPositionIds && validPositions.length !== targetPositionIds.length) {
      return NextResponse.json({ error: 'Jabatan tidak ditemukan' }, { status: 400 })
    }

    const scopeLabel =
      targetPositionIds === null
        ? 'Semua Jabatan'
        : validPositions.map((p) => p.value).join(', ')

    const window = await resolveSitePeriodWindow(site.id, site.cutoffDay, {
      monthKey: parsed.data.monthKey,
    })

    // Preload external read-only datasets in parallel outside the interactive transaction
    const preloadedExternal = await loadExternalSyncInputs(site.id, window, prisma)

    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM sites WHERE id = ${siteId} FOR UPDATE`

      const freshSite = await tx.site.findUnique({
        where: { id: siteId },
        select: { id: true, name: true, code: true, cutoffDay: true, timezone: true },
      })
      if (!freshSite) {
        throw new Error('SITE_NOT_FOUND')
      }
      const freshWindow = await resolveSitePeriodWindow(freshSite.id, freshSite.cutoffDay, {
        monthKey: parsed.data.monthKey,
        db: tx,
      })
      const windowUnchanged =
        freshSite.cutoffDay === site.cutoffDay &&
        freshWindow.startDate.getTime() === window.startDate.getTime() &&
        freshWindow.endDate.getTime() === window.endDate.getTime() &&
        freshWindow.cutoffDay === window.cutoffDay &&
        freshWindow.followPrevCutoff === window.followPrevCutoff

      const period = await tx.payrollPeriod.findUnique({
        where: { siteId_month: { siteId, month: freshWindow.monthDate } },
        select: { id: true, lockedAt: true },
      })
      if (period?.lockedAt) {
        throw new Error('LOCKED')
      }

      if (kind === 'earning') {
        const existingCount = await tx.payrollEarningAssignment.count({
          where: { siteId, earningRuleId: ruleId },
        })
        await tx.payrollEarningAssignment.deleteMany({
          where: { siteId, earningRuleId: ruleId },
        })

        if (enabled) {
          if (targetPositionIds === null) {
            await tx.payrollEarningAssignment.create({
              data: {
                siteId,
                earningRuleId: ruleId,
                positionId: null,
              },
            })
          } else {
            await tx.payrollEarningAssignment.createMany({
              data: targetPositionIds.map((pid) => ({
                siteId,
                earningRuleId: ruleId,
                positionId: pid,
              })),
            })
          }
        }

        const actionText = !enabled
          ? 'Menonaktifkan'
          : existingCount > 0
            ? 'Memperbarui jabatan'
            : 'Mengaktifkan'

        await tx.payrollAuditLog.create({
          data: {
            payrollPeriodId: period?.id ?? null,
            siteId,
            actorId: user.id,
            actorName: user.name,
            action: 'UPDATE_SITE_RULE',
            summary: enabled
              ? `${actionText} Earning "${rule.name}" di site ${site.code} (${scopeLabel}).`
              : `${actionText} Earning "${rule.name}" di site ${site.code}.`,
          },
        })
      } else {
        const existingCount = await tx.deductionRuleSiteAssignment.count({
          where: { siteId, deductionRuleId: ruleId },
        })
        await tx.deductionRuleSiteAssignment.deleteMany({
          where: { siteId, deductionRuleId: ruleId },
        })

        if (enabled) {
          if (targetPositionIds === null) {
            await tx.deductionRuleSiteAssignment.create({
              data: {
                siteId,
                deductionRuleId: ruleId,
                positionId: null,
              },
            })
          } else {
            await tx.deductionRuleSiteAssignment.createMany({
              data: targetPositionIds.map((pid) => ({
                siteId,
                deductionRuleId: ruleId,
                positionId: pid,
              })),
            })
          }
        }

        const actionText = !enabled
          ? 'Menonaktifkan'
          : existingCount > 0
            ? 'Memperbarui jabatan'
            : 'Mengaktifkan'

        await tx.payrollAuditLog.create({
          data: {
            payrollPeriodId: period?.id ?? null,
            siteId,
            actorId: user.id,
            actorName: user.name,
            action: 'UPDATE_SITE_RULE',
            summary: enabled
              ? `${actionText} Deduction "${rule.name}" di site ${site.code} (${scopeLabel}).`
              : `${actionText} Deduction "${rule.name}" di site ${site.code}.`,
          },
        })
      }

      await syncSitePayrollCalculations({
        siteId,
        monthKey: freshWindow.monthKey,
        actorId: user.id,
        actorName: user.name,
        tx,
        ...(windowUnchanged
          ? {
              preloadedExternal,
              preloadedSite: freshSite,
              preloadedWindow: freshWindow,
            }
          : {}),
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
