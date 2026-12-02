'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, ArrowUpRight, History, ShieldCheck } from 'lucide-react'
import { formatCurrency } from '@/lib/currency'

export type ReadinessStatus = 'near_cutoff' | 'draft' | 'finalized'

export interface SiteReadinessItem {
  siteId: string
  siteName: string
  employees: number
  cutoffLabel: string
  daysToCutoff: number | null
  issuesCount: number
  netPayroll: number
  status: ReadinessStatus
  payslipNote: string
}

export type DashboardActivityCategory = 'edit' | 'adjustment' | 'cutoff_lock' | 'payslip'

export interface DashboardActivityItem {
  id: string
  siteId: string
  siteName: string
  timestamp: string
  actorName: string
  actionLabel: string
  category: DashboardActivityCategory
  target: string
  detail: string
}

const readinessMeta: Record<
  ReadinessStatus,
  { label: string; dotClass: string; statusTextClass: string }
> = {
  near_cutoff: {
    label: 'Mendekati Cut-Off',
    dotClass: 'bg-amber-500',
    statusTextClass: 'text-amber-700',
  },
  draft: {
    label: 'Draft',
    dotClass: 'bg-slate-400',
    statusTextClass: 'text-muted-foreground',
  },
  finalized: {
    label: 'Finalized',
    dotClass: 'bg-emerald-500',
    statusTextClass: 'text-emerald-700',
  },
}

const activityDotClass: Record<DashboardActivityCategory, string> = {
  edit: 'bg-amber-500',
  adjustment: 'bg-slate-400',
  cutoff_lock: 'bg-emerald-500',
  payslip: 'bg-sky-500',
}

interface PayrollOperationsOverviewProps {
  readiness: SiteReadinessItem[]
  activities: DashboardActivityItem[]
}

export function PayrollOperationsOverview({ readiness, activities }: PayrollOperationsOverviewProps) {
  const [activityFilter, setActivityFilter] = useState<'all' | DashboardActivityCategory>('all')

  const finalizedCount = readiness.filter((r) => r.status === 'finalized').length
  const urgentCount = readiness.filter((r) => r.status === 'near_cutoff').length

  const filteredActivities = useMemo(() => {
    if (activityFilter === 'all') return activities
    return activities.filter((item) => item.category === activityFilter)
  }, [activities, activityFilter])

  return (
    <section
      className="grid items-stretch gap-4 lg:grid-cols-12"
      aria-label="Payroll readiness and cross-site audit log"
    >
      {/* Left: Payroll Readiness per Site (Seragam Gaya A) */}
      <div className="flex flex-col rounded-xl border bg-card lg:col-span-5">
        <div className="flex min-h-[48px] items-center justify-between border-b px-4 py-2.5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
            <h2 className="text-sm font-semibold">Payroll Readiness</h2>
          </div>
          <div className="flex items-center gap-1.5 text-xs tabular-nums">
            {urgentCount > 0 && (
              <>
                <span className="font-medium text-amber-700">{urgentCount} Urgent</span>
                <span className="text-muted-foreground/50">·</span>
              </>
            )}
            <span className="text-muted-foreground">
              {finalizedCount}/{readiness.length} Finalized
            </span>
          </div>
        </div>

        <div className="max-h-[340px] divide-y overflow-y-auto px-4">
          {readiness.map((site) => {
            const meta = readinessMeta[site.status]
            const statusText =
              site.status === 'near_cutoff' && site.daysToCutoff !== null
                ? `Cut-Off ${site.daysToCutoff}h lagi`
                : meta.label

            return (
              <Link
                key={site.siteId}
                href={`/payroll/management/${site.siteId}`}
                className="group -mx-4 flex items-start gap-3 px-4 py-2.5 transition hover:bg-muted/40"
              >
                <span
                  className={`mt-1.5 size-2 shrink-0 rounded-full ${meta.dotClass}`}
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-foreground group-hover:underline">
                      {site.siteName}
                    </span>
                    <span className="flex shrink-0 items-center gap-1 text-xs font-semibold tabular-nums text-foreground">
                      {formatCurrency(site.netPayroll)}
                      <ArrowUpRight
                        className="size-3 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground"
                        aria-hidden="true"
                      />
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-2 text-xs">
                    <span className="truncate text-muted-foreground tabular-nums">
                      {site.employees} karyawan · {site.cutoffLabel} ·{' '}
                      {site.issuesCount > 0 ? `${site.issuesCount} issue` : site.payslipNote}
                    </span>
                    <span className={`shrink-0 text-[11px] font-medium ${meta.statusTextClass}`}>
                      {statusText}
                    </span>
                  </div>
                </div>
              </Link>
            )
          })}
        </div>

        <div className="mt-auto flex items-center justify-between rounded-b-xl border-t bg-muted/30 px-4 py-2.5 text-[11px] text-muted-foreground">
          <span>Klik site untuk review &amp; finalize</span>
          <Link
            href="/payroll/management"
            className="inline-flex items-center gap-1 font-medium text-foreground hover:underline"
          >
            Payroll Management
            <ArrowRight className="size-3" aria-hidden="true" />
          </Link>
        </div>
      </div>

      {/* Right: Payroll Activity (Cross-Site Audit Log - Gaya A) */}
      <div className="flex flex-col rounded-xl border bg-card lg:col-span-7">
        <div className="flex min-h-[48px] flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
          <div className="flex items-center gap-2">
            <History className="size-4 text-primary" aria-hidden="true" />
            <h2 className="text-sm font-semibold">Payroll Activity</h2>
          </div>

          <div className="inline-flex rounded-lg bg-muted p-0.5 text-[11px]">
            {(
              [
                { key: 'all', label: 'Semua' },
                { key: 'edit', label: 'Edit & Import' },
                { key: 'adjustment', label: 'Adjustment' },
                { key: 'cutoff_lock', label: 'Cut-Off & Lock' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActivityFilter(tab.key)}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  activityFilter === tab.key
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="max-h-[360px] divide-y overflow-y-auto px-4">
          {filteredActivities.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted-foreground">
              Belum ada aktivitas pada filter ini.
            </p>
          ) : (
            filteredActivities.map((item) => (
              <div key={item.id} className="flex items-start gap-3 py-2.5">
                <span
                  className={`mt-1.5 size-2 shrink-0 rounded-full ${activityDotClass[item.category]}`}
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="truncate text-xs text-muted-foreground">
                      <span className="font-semibold text-foreground">{item.actorName}</span>
                      <span> · {item.actionLabel}</span>
                      <span className="font-medium text-foreground"> — {item.target}</span>
                    </p>
                    <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                      {item.timestamp}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-3 text-xs text-muted-foreground">
                    <p className="truncate">{item.detail}</p>
                    <span className="shrink-0 text-[11px]">{item.siteName}</span>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  )
}
