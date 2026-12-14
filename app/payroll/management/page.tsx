'use client'

import { useEffect, useMemo, useRef } from 'react'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { AlertCircle, Calendar, Download } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import type { CutoffOption } from '@/lib/payroll-cutoff'

interface SiteManagementRow {
  siteId: string
  siteName: string
  siteCode: string
  cutoffDay: CutoffOption
  cutoffLabel: string
  monthKey: string
  monthLabel: string
  cutoffRange: string
  employees: number
  syncedEmployees: number
  grossPayroll: number
  allowanceAmount: number
  deductionsAmount: number
  netPayroll: number
  status: 'locked' | 'draft' | 'ongoing'
  lockedAt: string | null
  issueCount: number
  unacknowledgedIssueCount: number
}

const fetcher = async (url: string) => {
  const res = await fetch(url)
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? 'Gagal memuat data payroll')
  return data as { sites: SiteManagementRow[]; staleSiteIds?: string[] }
}

const statusMeta: Record<
  SiteManagementRow['status'],
  { label: string; className: string }
> = {
  ongoing: {
    label: 'Ongoing',
    className: 'border-sky-200 bg-sky-50 text-sky-700',
  },
  draft: {
    label: 'Draft',
    className: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  locked: {
    label: 'Finalized',
    className: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  },
}

function escapeCsv(val: string | number): string {
  const str = String(val)
  if (/[",\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`
  return str
}

export default function PayrollManagementPage() {
  const router = useRouter()
  const { data, error, isLoading, mutate } = useSWR('/api/payroll/management', fetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 30_000,
  })
  const syncedStaleSigRef = useRef<string | null>(null)

  useEffect(() => {
    const staleIds = data?.staleSiteIds ?? []
    if (staleIds.length === 0) return
    const sig = staleIds.join(',')
    if (syncedStaleSigRef.current === sig) return
    syncedStaleSigRef.current = sig

    let cancelled = false
    fetch('/api/payroll/management', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ siteIds: staleIds, background: true }),
    })
      .then((res) => (res.ok ? mutate() : undefined))
      .catch(() => {
        if (!cancelled) syncedStaleSigRef.current = null
      })

    return () => {
      cancelled = true
    }
  }, [data?.staleSiteIds, mutate])

  const groupedByMonth = useMemo(() => {
    const sites = data?.sites ?? []
    const groups = new Map<string, { monthKey: string; monthLabel: string; sites: SiteManagementRow[] }>()
    for (const site of sites) {
      const existing = groups.get(site.monthKey)
      if (existing) {
        existing.sites.push(site)
      } else {
        groups.set(site.monthKey, {
          monthKey: site.monthKey,
          monthLabel: site.monthLabel,
          sites: [site],
        })
      }
    }
    return Array.from(groups.values()).sort((a, b) => a.monthKey.localeCompare(b.monthKey))
  }, [data?.sites])

  const handleExportAll = () => {
    const sites = data?.sites ?? []
    if (sites.length === 0) return

    const headers = [
      'Month',
      'Site Code',
      'Site Name',
      'Employees',
      'Cut-Off Label',
      'Cut-Off Range',
      'Gross Payroll',
      'Allowance',
      'Deductions',
      'Total Net Pay',
      'Status',
    ]
    const lines = [
      headers.join(','),
      ...sites.map((s) =>
        [
          escapeCsv(s.monthLabel),
          escapeCsv(s.siteCode),
          escapeCsv(s.siteName),
          s.employees,
          escapeCsv(s.cutoffLabel),
          escapeCsv(s.cutoffRange),
          s.grossPayroll,
          s.allowanceAmount,
          s.deductionsAmount,
          s.netPayroll,
          escapeCsv(statusMeta[s.status].label),
        ].join(','),
      ),
    ]

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `payroll-management-all-sites.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-3xl font-bold tracking-tight">Payroll Management</h1>
        <Button
          variant="outline"
          disabled={!data?.sites?.length}
          onClick={handleExportAll}
        >
          <Download className="mr-2 h-4 w-4" />
          Export All Sites
        </Button>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error.message}</span>
        </div>
      )}

      {isLoading && (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            Memuat dan menghitung payroll aktif per site...
          </CardContent>
        </Card>
      )}

      {!isLoading && !error && groupedByMonth.length === 0 && (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            Belum ada site terdaftar.
          </CardContent>
        </Card>
      )}

      {groupedByMonth.map((group, groupIndex) => {
        const totalEmployees = group.sites.reduce((sum, s) => sum + s.employees, 0)
        const totalGross = group.sites.reduce((sum, s) => sum + s.grossPayroll, 0)
        const totalAllowance = group.sites.reduce((sum, s) => sum + s.allowanceAmount, 0)
        const totalDeductions = group.sites.reduce((sum, s) => sum + s.deductionsAmount, 0)
        const totalNet = group.sites.reduce((sum, s) => sum + s.netPayroll, 0)

        return (
          <Card key={group.monthKey} className="overflow-hidden">
            <CardHeader className="pb-4">
              <div className="flex flex-wrap items-center gap-2">
                <Calendar className="h-4 w-4 text-primary" />
                <CardTitle>{group.monthLabel}</CardTitle>
                <Badge variant="outline" className="font-normal">
                  {groupIndex === 0 ? 'Active Cycle' : 'New Book'}
                </Badge>
              </div>
              <CardDescription>
                {group.sites.length} site{group.sites.length > 1 ? 's' : ''} · {totalEmployees} employees
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <div className="grid grid-cols-2 gap-4 rounded-lg border bg-muted/20 p-4 md:grid-cols-4">
                <div className="flex flex-col gap-1">
                  <span className="text-xs text-muted-foreground">Total Payroll</span>
                  <span className="text-xl font-bold tabular-nums">{formatCurrency(totalGross)}</span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-xs text-muted-foreground">Allowance</span>
                  <span className="text-xl font-bold tabular-nums text-emerald-700">
                    {formatCurrency(totalAllowance)}
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-xs text-muted-foreground">Deductions</span>
                  <span className="text-xl font-bold tabular-nums text-red-600">
                    -{formatCurrency(totalDeductions)}
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-xs text-muted-foreground">Total Net Pay</span>
                  <span className="text-xl font-bold tabular-nums text-primary">
                    {formatCurrency(totalNet)}
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader className="bg-muted/40">
                    <TableRow>
                      <TableHead>Site</TableHead>
                      <TableHead className="text-right">Employees</TableHead>
                      <TableHead>Cut-Off Date</TableHead>
                      <TableHead className="text-right">Total Net Pay</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {group.sites.map((site) => {
                      const meta = statusMeta[site.status]
                      return (
                        <TableRow
                          key={site.siteId}
                          className="cursor-pointer hover:bg-muted/40"
                          onClick={() =>
                            router.push(
                              `/payroll/management/${site.siteId}?month=${encodeURIComponent(site.monthKey)}`,
                            )
                          }
                        >
                          <TableCell>
                            <div className="font-medium">{site.siteName}</div>
                            <div className="text-xs text-muted-foreground">{site.siteCode}</div>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{site.employees}</TableCell>
                          <TableCell>
                            <div className="text-sm font-medium">{site.cutoffLabel}</div>
                            <div className="text-xs tabular-nums text-muted-foreground">
                              {site.cutoffRange}
                            </div>
                          </TableCell>
                          <TableCell className="text-right font-semibold tabular-nums">
                            {formatCurrency(site.netPayroll)}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className={meta.className}>
                              {meta.label}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation()
                                router.push(
                                  `/payroll/management/${site.siteId}?month=${encodeURIComponent(site.monthKey)}`,
                                )
                              }}
                            >
                              Manage Details
                            </Button>
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        )
      })}
    </div>
  )
}
