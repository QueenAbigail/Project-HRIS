'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ArrowUpRight, CheckCircle2, Clock3, History, ShieldCheck } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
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
  { label: string; badgeClass: string; rowClass: string; icon: typeof AlertTriangle }
> = {
  near_cutoff: {
    label: 'Mendekati Cut-Off',
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-800',
    rowClass: 'border-amber-200/80 bg-amber-50/30 hover:bg-amber-50/60',
    icon: AlertTriangle,
  },
  draft: {
    label: 'Draft',
    badgeClass: 'border-slate-200 bg-slate-100 text-slate-700',
    rowClass: 'border-border bg-background hover:bg-muted/40',
    icon: Clock3,
  },
  finalized: {
    label: 'Finalized',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    rowClass: 'border-emerald-200/60 bg-emerald-50/20 hover:bg-emerald-50/40',
    icon: CheckCircle2,
  },
}

const activityBadgeMeta: Record<DashboardActivityCategory, string> = {
  edit: 'border-amber-200 bg-amber-50 text-amber-800',
  adjustment: 'border-purple-200 bg-purple-50 text-purple-700',
  cutoff_lock: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  payslip: 'border-sky-200 bg-sky-50 text-sky-700',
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
      className="grid gap-4 lg:grid-cols-12"
      aria-label="Payroll readiness and cross-site audit log"
    >
      {/* Left: Payroll Readiness per Site */}
      <div className="flex flex-col rounded-xl border bg-card lg:col-span-5">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
            <h2 className="text-sm font-semibold">Payroll Readiness</h2>
          </div>
          <div className="flex items-center gap-1.5 text-xs">
            {urgentCount > 0 && (
              <Badge variant="outline" className="border-amber-200 bg-amber-50 px-2 py-0 text-[11px] text-amber-800">
                {urgentCount} Urgent
              </Badge>
            )}
            <span className="text-muted-foreground tabular-nums">
              {finalizedCount}/{readiness.length} Finalized
            </span>
          </div>
        </div>

        <div className="max-h-[360px] space-y-2 overflow-y-auto p-3">
          {readiness.map((site) => {
            const meta = readinessMeta[site.status]
            const StatusIcon = meta.icon
            const badgeText =
              site.status === 'near_cutoff' && site.daysToCutoff !== null
                ? `Cut-Off ${site.daysToCutoff}h lagi`
                : meta.label

            return (
              <Link
                key={site.siteId}
                href={`/payroll/management/${site.siteId}`}
                className={`group flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 transition ${meta.rowClass}`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusIcon
                      className={`size-3.5 shrink-0 ${
                        site.status === 'near_cutoff'
                          ? 'text-amber-600'
                          : site.status === 'finalized'
                            ? 'text-emerald-600'
                            : 'text-slate-500'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="truncate text-sm font-semibold">{site.siteName}</span>
                    <Badge variant="outline" className={`px-1.5 py-0 text-[10px] ${meta.badgeClass}`}>
                      {badgeText}
                    </Badge>
                  </div>
                  <p className="mt-1 truncate pl-5 text-xs text-muted-foreground tabular-nums">
                    {site.employees} karyawan · {site.cutoffLabel} ·{' '}
                    {site.issuesCount > 0 ? `${site.issuesCount} issue` : site.payslipNote}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2 text-right">
                  <span className="text-xs font-semibold tabular-nums text-foreground">
                    {formatCurrency(site.netPayroll)}
                  </span>
                  <ArrowUpRight
                    className="size-3.5 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground"
                    aria-hidden="true"
                  />
                </div>
              </Link>
            )
          })}
        </div>
      </div>

      {/* Right: Payroll Activity (Cross-Site Audit Log) */}
      <div className="flex flex-col rounded-xl border bg-card lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <div className="flex items-center gap-2">
            <History className="size-4 text-primary" aria-hidden="true" />
            <h2 className="text-sm font-semibold">Payroll Activity</h2>
          </div>

          <div className="flex flex-wrap items-center gap-1">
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
                className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                  activityFilter === tab.key
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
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
              <div key={item.id} className="py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <Badge
                      variant="outline"
                      className={`px-1.5 py-0 text-[10px] ${activityBadgeMeta[item.category]}`}
                    >
                      {item.actionLabel}
                    </Badge>
                    <Badge variant="outline" className="px-1.5 py-0 text-[10px] text-muted-foreground">
                      {item.siteName}
                    </Badge>
                    <span className="truncate text-xs font-semibold text-foreground">{item.target}</span>
                  </div>
                  <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                    {item.timestamp}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-3 text-xs text-muted-foreground">
                  <p className="truncate">{item.detail}</p>
                  <span className="shrink-0 font-medium text-foreground/80">{item.actorName}</span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  )
}
