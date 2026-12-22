import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import {
  ensureSitePeriod,
  formatCutoffLabel,
  isValidMonthKey,
  parsePeriodNotesMeta,
  resolveSitePeriodWindow,
  syncSitePayrollCalculations,
  type PeriodNotesMeta,
} from '@/lib/payroll-engine'
import { isValidCutoffOption } from '@/lib/payroll-cutoff'

const cutoffSchema = z.object({
  cutoffDay: z.string().refine(isValidCutoffOption, 'Invalid cut-off option'),
  followPrevCutoff: z.boolean().optional(),
  monthKey: z.string().refine(isValidMonthKey, 'Invalid monthKey').optional(),
})

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ siteId: string }> },
) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!canManagePayroll(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { siteId } = await context.params
  const parsed = cutoffSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid cut-off option' }, { status: 400 })
  }

  try {
    const result = await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT id FROM sites WHERE id = ${siteId} FOR UPDATE`

        const site = await tx.site.findUnique({
          where: { id: siteId },
          select: { id: true, code: true, cutoffDay: true },
        })
        if (!site) throw new Error('SITE_NOT_FOUND')

        const currentWin = await resolveSitePeriodWindow(siteId, site.cutoffDay, {
          monthKey: parsed.data.monthKey,
          db: tx,
        })

        const existingTarget = await tx.payrollPeriod.findUnique({
          where: { siteId_month: { siteId, month: currentWin.monthDate } },
          select: { id: true, lockedAt: true, notes: true },
        })
        if (existingTarget?.lockedAt) {
          throw new Error('LOCKED')
        }

        const lockedAfter = await tx.payrollPeriod.findFirst({
          where: { siteId, month: { gt: currentWin.monthDate }, lockedAt: { not: null } },
          orderBy: { month: 'asc' },
          select: { month: true },
        })
        if (lockedAfter) {
          throw new Error('NEXT_PERIOD_LOCKED')
        }

        const desiredFollowPrev = parsed.data.followPrevCutoff ?? false
        const desiredCutoff = desiredFollowPrev ? currentWin.prevCutoffDay : parsed.data.cutoffDay

        const window = await resolveSitePeriodWindow(siteId, site.cutoffDay, {
          monthKey: currentWin.monthKey,
          db: tx,
          overrideCutoffDay: desiredCutoff,
          overrideFollowPrev: desiredFollowPrev,
        })

        const targetPeriod = await ensureSitePeriod(site.id, window, tx)
        await tx.$executeRaw`SELECT id FROM payroll_periods WHERE id = ${targetPeriod.id} FOR UPDATE`
        const freshTarget = await tx.payrollPeriod.findUnique({
          where: { id: targetPeriod.id },
          select: { id: true, lockedAt: true, notes: true },
        })
        if (!freshTarget || freshTarget.lockedAt) {
          throw new Error('LOCKED')
        }

        const prevMeta = parsePeriodNotesMeta(freshTarget.notes)
        const nextAck = prevMeta.acknowledgedIssues ? { ...prevMeta.acknowledgedIssues } : undefined
        if (nextAck) {
          delete nextAck['CUTOFF_TRANSITION']
        }
        const nextMeta: PeriodNotesMeta = {
          ...prevMeta,
          cutoffDay: window.cutoffDay,
          followPrevCutoff: window.followPrevCutoff,
          ...(nextAck ? { acknowledgedIssues: nextAck } : {}),
        }

        await tx.payrollPeriod.update({
          where: { id: targetPeriod.id },
          data: {
            startDate: window.startDate,
            endDate: window.endDate,
            notes: JSON.stringify(nextMeta),
          },
        })

        // Propagate cleanly to future unlocked periods that still follow previous month
        const futureUnlocked = await tx.payrollPeriod.findMany({
          where: { siteId, month: { gt: window.monthDate }, lockedAt: null },
          orderBy: { month: 'asc' },
          select: { id: true, month: true, notes: true },
        })

        const futureToResync: Array<{ monthKey: string }> = []
        let latestCutoff = window.cutoffDay
        for (const fp of futureUnlocked) {
          const fpMonthKey = `${fp.month.getUTCFullYear()}-${String(fp.month.getUTCMonth() + 1).padStart(2, '0')}`
          const fpMeta = parsePeriodNotesMeta(fp.notes)
          if (fpMeta.followPrevCutoff === false) {
            if (fpMeta.cutoffDay && isValidCutoffOption(fpMeta.cutoffDay)) {
              latestCutoff = fpMeta.cutoffDay
            }
            continue
          }

          const fpWin = await resolveSitePeriodWindow(siteId, window.cutoffDay, {
            monthKey: fpMonthKey,
            db: tx,
          })
          const fpAck = fpMeta.acknowledgedIssues ? { ...fpMeta.acknowledgedIssues } : undefined
          if (fpAck) {
            delete fpAck['CUTOFF_TRANSITION']
          }
          await tx.payrollPeriod.update({
            where: { id: fp.id },
            data: {
              startDate: fpWin.startDate,
              endDate: fpWin.endDate,
              notes: JSON.stringify({
                ...fpMeta,
                cutoffDay: fpWin.cutoffDay,
                followPrevCutoff: true,
                ...(fpAck ? { acknowledgedIssues: fpAck } : {}),
              } satisfies PeriodNotesMeta),
            },
          })
          latestCutoff = fpWin.cutoffDay
          const calcCount = await tx.payrollCalculation.count({ where: { payrollPeriodId: fp.id } })
          if (calcCount > 0) {
            futureToResync.push({ monthKey: fpMonthKey })
          }
        }

        // Update site.cutoffDay to the latest period's cutoff so brand-new months default smoothly
        const latestLockedAfter = await tx.payrollPeriod.findFirst({
          where: { siteId, month: { gt: window.monthDate }, lockedAt: { not: null } },
          orderBy: { month: 'desc' },
          select: { month: true },
        })
        const updated = await tx.site.update({
          where: { id: siteId },
          data: {
            cutoffDay: latestLockedAfter && futureUnlocked.length === 0 ? site.cutoffDay : latestCutoff,
          },
          select: { id: true, cutoffDay: true },
        })

        await tx.payrollAuditLog.create({
          data: {
            payrollPeriodId: targetPeriod.id,
            siteId,
            actorId: user.id,
            actorName: user.name,
            action: 'SET_CUTOFF',
            summary: `Cut-off ${site.code} (${window.monthLabel}) diubah menjadi ${formatCutoffLabel(window.cutoffDay)} (${window.cutoffRangeLabel})${window.followPrevCutoff ? ' [Mengikuti bulan sebelumnya]' : ' [Custom periode]'}.`,
          },
        })

        await syncSitePayrollCalculations({
          siteId,
          monthKey: window.monthKey,
          actorId: user.id,
          actorName: user.name,
          tx,
        })

        for (const f of futureToResync) {
          await syncSitePayrollCalculations({
            siteId,
            monthKey: f.monthKey,
            actorId: user.id,
            actorName: user.name,
            tx,
          })
        }

        return { updated, window }
      },
      { timeout: 30000 },
    )

    return NextResponse.json({ site: result.updated, window: result.window })
  } catch (err) {
    if (err instanceof Error && err.message === 'SITE_NOT_FOUND') {
      return NextResponse.json({ error: 'Site not found' }, { status: 404 })
    }
    if (err instanceof Error && err.message === 'NEXT_PERIOD_LOCKED') {
      return NextResponse.json(
        { error: 'Periode berikutnya sudah Finalized & Locked. Cut-off periode ini tidak dapat diubah agar rentang tanggal tidak bertabrakan.' },
        { status: 409 },
      )
    }
    if (err instanceof Error && (err.message === 'LOCKED' || err.message.includes('Finalized & Locked'))) {
      return NextResponse.json(
        { error: 'Periode sudah Finalized & Locked. Cut-off tidak dapat diubah.' },
        { status: 409 },
      )
    }
    console.error('[v0] Failed to update site cutoff:', err)
    return NextResponse.json({ error: 'Failed to update cut-off' }, { status: 500 })
  }
}
