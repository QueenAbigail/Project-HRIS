import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import {
  buildSiteValidationIssues,
  checkSitePayrollStaleness,
  ensureSitePeriod,
  isValidMonthKey,
  resolveSitePeriodWindow,
} from '@/lib/payroll-engine'

const lockSchema = z.object({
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
  const rawBody = await req.json().catch(() => ({}))
  const parsed = lockSchema.safeParse(rawBody && typeof rawBody === 'object' ? rawBody : {})
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid input' }, { status: 400 })
  }

  try {
    const site = await prisma.site.findUnique({
      where: { id: siteId },
      select: { id: true, code: true, name: true, cutoffDay: true },
    })
    if (!site) return NextResponse.json({ error: 'Site not found' }, { status: 404 })

    const window = await resolveSitePeriodWindow(site.id, site.cutoffDay, {
      monthKey: parsed.data.monthKey,
    })
    const period = await ensureSitePeriod(site.id, window)

    if (period.lockedAt) {
      return NextResponse.json({ error: 'Periode sudah Finalized & Locked.' }, { status: 409 })
    }

    const issues = await buildSiteValidationIssues(site.id, window, period.notes)
    const unacknowledged = issues.filter((i) => !i.acknowledged)
    if (unacknowledged.length > 0) {
      return NextResponse.json(
        {
          error: `Masih ada ${unacknowledged.length} item di Issues & Validation yang belum di-review/konfirmasi HR.`,
          unacknowledgedIssues: unacknowledged,
        },
        { status: 409 },
      )
    }

    const now = new Date()
    const outcome = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM sites WHERE id = ${siteId} FOR UPDATE`

      const freshSite = await tx.site.findUnique({
        where: { id: siteId },
        select: { id: true, code: true, cutoffDay: true },
      })
      if (!freshSite) return { status: 'not_found' as const }

      const freshWindow = await resolveSitePeriodWindow(freshSite.id, freshSite.cutoffDay, {
        monthKey: parsed.data.monthKey,
        db: tx,
      })
      const freshPeriod = await tx.payrollPeriod.findUnique({
        where: { siteId_month: { siteId: freshSite.id, month: freshWindow.monthDate } },
        select: { id: true, lockedAt: true, notes: true },
      })
      if (!freshPeriod || freshPeriod.id !== period.id) {
        return { status: 'cutoff_changed' as const }
      }

      await tx.$executeRaw`SELECT id FROM payroll_periods WHERE id = ${freshPeriod.id} FOR UPDATE`
      const lockedCheck = await tx.payrollPeriod.findUnique({
        where: { id: freshPeriod.id },
        select: { lockedAt: true, notes: true },
      })
      if (!lockedCheck || lockedCheck.lockedAt) {
        return { status: 'already_locked' as const }
      }

      const [activeEmployees, calcs] = await Promise.all([
        tx.user.findMany({
          where: { siteId: freshSite.id, status: 'ACTIVE' },
          select: { id: true },
        }),
        tx.payrollCalculation.findMany({
          where: { payrollPeriodId: freshPeriod.id },
          select: { userId: true, calculatedAt: true },
        }),
      ])
      if (activeEmployees.length > 0 && calcs.length === 0) {
        return { status: 'not_synced' as const }
      }
      const calcUserIds = new Set(calcs.map((c) => c.userId))
      const missingCount = activeEmployees.filter((emp) => !calcUserIds.has(emp.id)).length
      if (missingCount > 0) {
        return { status: 'incomplete' as const, missingCount }
      }
      const isStale = await checkSitePayrollStaleness({
        siteId: freshSite.id,
        window: freshWindow,
        periodId: freshPeriod.id,
        periodNotes: lockedCheck.notes,
        calculations: calcs,
        db: tx,
      })
      if (isStale) {
        return { status: 'stale' as const }
      }

      const freshIssues = await buildSiteValidationIssues(freshSite.id, freshWindow, lockedCheck.notes, tx)
      const freshUnacknowledged = freshIssues.filter((i) => !i.acknowledged)
      if (freshUnacknowledged.length > 0) {
        return { status: 'unacknowledged' as const, issues: freshUnacknowledged }
      }

      const claim = await tx.payrollPeriod.updateMany({
        where: { id: freshPeriod.id, lockedAt: null },
        data: {
          status: 'approved',
          approvedBy: user.id,
          approvedAt: now,
          lockedBy: user.id,
          lockedAt: now,
          startDate: freshWindow.startDate,
          endDate: freshWindow.endDate,
        },
      })
      if (claim.count === 0) return { status: 'already_locked' as const }

      await tx.payrollCalculation.updateMany({
        where: { payrollPeriodId: freshPeriod.id },
        data: {
          status: 'approved_for_payment',
          approvedAt: now,
        },
      })
      await tx.payrollAuditLog.create({
        data: {
          payrollPeriodId: freshPeriod.id,
          siteId: freshSite.id,
          actorId: user.id,
          actorName: user.name,
          action: 'FINALIZE_LOCK',
          summary: `Periode ${freshWindow.monthLabel} (${freshSite.code}) di-Finalize & Lock oleh ${user.name}. Proteksi anti-backdate aktif.`,
        },
      })
      return { status: 'locked' as const }
    })

    if (outcome.status === 'not_found') {
      return NextResponse.json({ error: 'Site not found' }, { status: 404 })
    }
    if (outcome.status === 'cutoff_changed') {
      return NextResponse.json(
        { error: 'Cut-off site berubah saat proses lock. Silakan refresh dan coba lagi.' },
        { status: 409 },
      )
    }
    if (outcome.status === 'already_locked') {
      return NextResponse.json({ error: 'Periode sudah Finalized & Locked.' }, { status: 409 })
    }
    if (outcome.status === 'not_synced') {
      return NextResponse.json(
        { error: 'Periode belum memiliki perhitungan gaji. Jalankan Sync App terlebih dahulu sebelum Finalize & Lock.' },
        { status: 409 },
      )
    }
    if (outcome.status === 'incomplete') {
      return NextResponse.json(
        { error: `Masih ada ${outcome.missingCount} karyawan aktif yang belum memiliki perhitungan gaji. Jalankan Sync App terlebih dahulu.` },
        { status: 409 },
      )
    }
    if (outcome.status === 'stale') {
      return NextResponse.json(
        { error: 'Data sumber payroll berubah sejak sync terakhir. Jalankan Sync App terlebih dahulu sebelum Finalize & Lock.' },
        { status: 409 },
      )
    }
    if (outcome.status === 'unacknowledged') {
      return NextResponse.json(
        {
          error: `Masih ada ${outcome.issues.length} item di Issues & Validation yang belum di-review/konfirmasi HR.`,
          unacknowledgedIssues: outcome.issues,
        },
        { status: 409 },
      )
    }

    return NextResponse.json({ locked: true, lockedAt: now.toISOString() })
  } catch (err) {
    console.error('[v0] Failed to finalize & lock period:', err)
    return NextResponse.json({ error: 'Failed to finalize & lock period' }, { status: 500 })
  }
}
