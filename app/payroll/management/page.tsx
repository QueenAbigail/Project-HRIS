'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Input } from '@/components/ui/input'
import { MetricStrip } from '@/components/ui/metric-strip'
import { AlertCircle, Calendar, Download, RefreshCw, Search } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'

interface SiteManagementRow {
  siteId: string
  siteName: string
  siteCode: string
  cutoffDay: '15' | '20' | '25' | 'end_of_month'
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
  status: 'locked' | 'draft' | 'not_synced'
  lockedAt: string | null
  issueCount: number
  unacknowledgedIssueCount: number
}

const fetcher = async (url: string) => {
  const res = await fetch(url)
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? 'Gagal memuat data payroll')
  return data as { sites: SiteManagementRow[] }
}

const periodChoices = [
  { value: '2026-12', label: 'December 2026 (Data PPLI)' },
  { value: 'auto', label: 'Active Cycle (Sesuai Cut-Off Hari Ini)' },
  { value: '2027-01', label: 'January 2027' },
  { value: '2026-11', label: 'November 2026' },
]

export default function PayrollManagementPage() {
  const router = useRouter()
  const [selectedPeriod, setSelectedPeriod] = useState<string>('2026-12')
  const [searchQuery, setSearchQuery] = useState('')
  const [syncingAll, setSyncingAll] = useState(false)
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const apiUrl =
    selectedPeriod === 'auto'
      ? '/api/payroll/management'
      : `/api/payroll/management?month=${encodeURIComponent(selectedPeriod)}`

  const { data, error, isLoading, mutate } = useSWR(apiUrl, fetcher)

  const filteredSites = useMemo(() => {
    const list = data?.sites ?? []
    const q = searchQuery.trim().toLowerCase()
    if (!q) return list
    return list.filter(
      (s) =>
        s.siteName.toLowerCase().includes(q) ||
        s.siteCode.toLowerCase().includes(q),
    )
  }, [data?.sites, searchQuery])

  const groupedByMonth = useMemo(() => {
    const groups = new Map<string, { monthKey: string; monthLabel: string; sites: SiteManagementRow[] }>()
    for (const site of filteredSites) {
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
  }, [filteredSites])

  const totals = useMemo(() => {
    const list = filteredSites
    return {
      sitesCount: list.length,
      employeesCount: list.reduce((s, r) => s + r.employees, 0),
      netPayroll: list.reduce((s, r) => s + r.netPayroll, 0),
      sitesWithIssues: list.filter((r) => r.unacknowledgedIssueCount > 0).length,
    }
  }, [filteredSites])

  const handleSyncAll = async () => {
    setSyncingAll(true)
    setBanner(null)
    try {
      const res = await fetch('/api/payroll/management', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          monthKey: selectedPeriod === 'auto' ? undefined : selectedPeriod,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Gagal sync semua site')
      await mutate()
      setBanner({
        type: 'success',
        text: `Sync selesai: ${json.syncedSites} site diperbarui${json.skippedLockedSites > 0 ? `, ${json.skippedLockedSites} site terkunci dilewati` : ''}.`,
      })
    } catch (e) {
      setBanner({
        type: 'error',
        text: e instanceof Error ? e.message : 'Gagal menjalankan sync semua site.',
      })
    } finally {
      setSyncingAll(false)
    }
  }

  const handleExportCsv = () => {
    if (filteredSites.length === 0) return
    const headers = [
      'Site Code',
      'Site Name',
      'Period',
      'Cut-off Range',
      'Employees',
      'Gross Payroll',
      'Allowance',
      'Deductions',
      'Net Payroll',
      'Status',
      'Unresolved Issues',
    ]
    const safeCsv = (v: string) => {
      const neutralized = /^[=+\-@\t\r]/.test(v.trimStart()) ? `'${v}` : v
      return `"${neutralized.replace(/"/g, '""')}"`
    }
    const rows = filteredSites.map((s) => [
      safeCsv(s.siteCode),
      safeCsv(s.siteName),
      safeCsv(s.monthLabel),
      safeCsv(s.cutoffRange),
      s.employees,
      s.grossPayroll,
      s.allowanceAmount,
      s.deductionsAmount,
      s.netPayroll,
      safeCsv(s.status),
      s.unacknowledgedIssueCount,
    ])
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `payroll-sites-${selectedPeriod}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Payroll Management</h1>
          <p className="text-sm text-muted-foreground">
            Perhitungan gaji otomatis per site berdasarkan jadwal, absensi, cuti/BKO, lembur, dan potongan aktif.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            disabled={filteredSites.length === 0}
          >
            <Download className="mr-1.5 h-4 w-4" />
            Export CSV
          </Button>
          <Button size="sm" onClick={handleSyncAll} disabled={syncingAll}>
            <RefreshCw className={`mr-1.5 h-4 w-4 ${syncingAll ? 'animate-spin' : ''}`} />
            {syncingAll ? 'Syncing...' : 'Sync All Sites'}
          </Button>
        </div>
      </div>

      <MetricStrip
        items={[
          { label: 'Total Site', value: `${totals.sitesCount}` },
          { label: 'Karyawan Aktif', value: `${totals.employeesCount}` },
          { label: 'Total Net Payroll', value: formatCurrency(totals.netPayroll) },
          {
            label: 'Need Action HR',
            value: `${totals.sitesWithIssues} Site`,
            tone: totals.sitesWithIssues > 0 ? 'warning' : 'success',
          },
        ]}
      />

      {banner && (
        <div
          className={`flex items-center justify-between rounded-md border px-3 py-2 text-sm ${
            banner.type === 'error'
              ? 'border-destructive/30 bg-destructive/10 text-destructive'
              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            className="text-xs underline"
            onClick={() => setBanner(null)}
          >
            Tutup
          </button>
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama atau kode site..."
            className="pl-8"
          />
        </div>
        <div className="flex items-center gap-2">
          <Calendar className="h-4 w-4 text-muted-foreground" />
          <Select value={selectedPeriod} onValueChange={setSelectedPeriod}>
            <SelectTrigger className="w-[260px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {periodChoices.map((p) => (
                <SelectItem key={p.value} value={p.value}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {error && (
        <Card className="border-destructive/30">
          <CardContent className="py-6 text-sm text-destructive">
            {error.message}
          </CardContent>
        </Card>
      )}

      {isLoading ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Memuat data payroll seluruh site...
          </CardContent>
        </Card>
      ) : groupedByMonth.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Tidak ada site yang cocok dengan filter pencarian.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          {groupedByMonth.map((group) => (
            <Card key={group.monthKey}>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                <div>
                  <CardTitle className="text-base font-semibold">
                    {group.monthLabel}
                  </CardTitle>
                  <CardDescription>
                    {group.sites.length} site berada di periode buku ini
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent className="pt-0">
                <div className="overflow-x-auto rounded-lg border">
                  <Table className="min-w-[920px]">
                    <TableHeader className="bg-muted/40">
                      <TableRow>
                        <TableHead>Site</TableHead>
                        <TableHead>Cut-off Range</TableHead>
                        <TableHead className="text-center">Employees</TableHead>
                        <TableHead className="text-right">Gross Payroll</TableHead>
                        <TableHead className="text-right">Net Payroll</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {group.sites.map((site) => {
                        const statusLabel =
                          site.status === 'locked'
                            ? 'Locked'
                            : site.status === 'draft'
                              ? 'Draft'
                              : 'Not Synced'
                        const dotClass =
                          site.status === 'locked'
                            ? 'bg-emerald-500'
                            : site.status === 'draft'
                              ? 'bg-amber-500'
                              : 'bg-slate-400'
                        const textClass =
                          site.status === 'locked'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : site.status === 'draft'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-muted-foreground'

                        return (
                          <TableRow key={site.siteId} className="hover:bg-muted/30">
                            <TableCell>
                              <div className="font-medium">{site.siteName}</div>
                              <div className="text-xs text-muted-foreground">
                                {site.siteCode} · Cut-off {site.cutoffLabel}
                              </div>
                            </TableCell>
                            <TableCell className="text-sm tabular-nums text-muted-foreground">
                              {site.cutoffRange}
                            </TableCell>
                            <TableCell className="text-center text-sm tabular-nums">
                              {site.employees}
                            </TableCell>
                            <TableCell className="text-right text-sm tabular-nums">
                              {formatCurrency(site.grossPayroll)}
                            </TableCell>
                            <TableCell className="text-right text-sm font-semibold tabular-nums">
                              {formatCurrency(site.netPayroll)}
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-col gap-1">
                                <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${textClass}`}>
                                  <span className={`size-2 rounded-full ${dotClass}`} />
                                  {statusLabel}
                                </span>
                                {site.unacknowledgedIssueCount > 0 && (
                                  <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-400">
                                    <AlertCircle className="h-3 w-3" />
                                    {site.unacknowledgedIssueCount} Need Action HR
                                  </span>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="text-right">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  router.push(
                                    `/payroll/management/${site.siteId}?month=${site.monthKey}`,
                                  )
                                }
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
          ))}
        </div>
      )}
    </div>
  )
}
