'use client'

import { use, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import useSWR from 'swr'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { MetricStrip } from '@/components/ui/metric-strip'
import {
  AlertCircle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Download,
  Edit,
  Eye,
  Lock,
  RefreshCw,
  Search,
  Upload,
} from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import { SiteAdjustmentsTab } from '@/components/payroll/management/site-adjustments-tab'
import { SiteValidationTab } from '@/components/payroll/management/site-validation-tab'
import type {
  CutoffDayValue,
  SiteDetailResponse,
  SiteEmployeeCalculation,
} from '@/components/payroll/management/site-detail-api-types'

const fetcher = async (url: string) => {
  const res = await fetch(url)
  const json = await res.json()
  if (!res.ok) throw new Error(json.error ?? 'Gagal memuat detail payroll site')
  return json as SiteDetailResponse
}

const cutoffOptions: { value: CutoffDayValue; label: string }[] = [
  { value: '15', label: 'Tanggal 15 (16 bulan lalu - 15 bulan ini)' },
  { value: '20', label: 'Tanggal 20 (21 bulan lalu - 20 bulan ini)' },
  { value: '25', label: 'Tanggal 25 (26 bulan lalu - 25 bulan ini)' },
  { value: 'end_of_month', label: 'End of Month (1 - akhir bulan)' },
]

export default function SitePayrollDetailsPage({
  params,
}: {
  params: Promise<{ siteId: string }>
}) {
  const { siteId } = use(params)
  const router = useRouter()
  const searchParams = useSearchParams()
  const monthParam = searchParams.get('month') ?? '2026-12'

  const apiUrl = `/api/payroll/management/${siteId}?month=${encodeURIComponent(monthParam)}`
  const { data, error, isLoading, mutate } = useSWR(apiUrl, fetcher)

  const [activeTab, setActiveTab] = useState('summary')
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [syncing, setSyncing] = useState(false)

  // Employee filters
  const [empSearch, setEmpSearch] = useState('')
  const [empSourceFilter, setEmpSourceFilter] = useState<string>('all')

  // Modals
  const [cutoffOpen, setCutoffOpen] = useState(false)
  const [cutoffDraft, setCutoffDraft] = useState<CutoffDayValue>('end_of_month')
  const [savingCutoff, setSavingCutoff] = useState(false)

  const [viewingEmployee, setViewingEmployee] = useState<SiteEmployeeCalculation | null>(null)
  const [editingEmployee, setEditingEmployee] = useState<SiteEmployeeCalculation | null>(null)
  const [editForm, setEditForm] = useState({
    effectiveDays: 0,
    presentDays: 0,
    alphaDays: 0,
    baseSalary: 0,
    positionAllowance: 0,
    earningsAmount: 0,
    overtimeEarnings: 0,
    totalDeductions: 0,
    note: '',
  })
  const [savingEdit, setSavingEdit] = useState(false)

  const [addAdjOpen, setAddAdjOpen] = useState(false)
  const [adjForm, setAdjForm] = useState({
    userId: '',
    category: 'bonus' as 'bonus' | 'overtime' | 'deduction',
    amount: '',
    reason: '',
  })
  const [savingAdj, setSavingAdj] = useState(false)

  const [importOpen, setImportOpen] = useState(false)
  const [importText, setImportText] = useState('')
  const [importing, setImporting] = useState(false)

  const [lockModalOpen, setLockModalOpen] = useState(false)
  const [locking, setLocking] = useState(false)

  const isLocked = data?.period.isLocked ?? false
  const unacknowledgedIssues = useMemo(
    () => (data?.issues ?? []).filter((i) => !i.acknowledged),
    [data?.issues],
  )

  const totals = useMemo(() => {
    const list = data?.employees ?? []
    return {
      employees: list.length,
      gross: list.reduce((s, e) => s + e.grossSalary, 0),
      base: list.reduce((s, e) => s + e.baseSalary, 0),
      overtime: list.reduce((s, e) => s + e.overtimeEarnings, 0),
      allowances: list.reduce((s, e) => s + e.positionAllowance + e.earningsAmount, 0),
      deductions: list.reduce((s, e) => s + e.alphaDeduction + e.totalDeductions, 0),
      net: list.reduce((s, e) => s + e.netPay, 0),
    }
  }, [data?.employees])

  const filteredEmployees = useMemo(() => {
    const list = data?.employees ?? []
    const q = empSearch.trim().toLowerCase()
    return list.filter((e) => {
      if (q && !e.name.toLowerCase().includes(q) && !(e.employeeCode ?? '').toLowerCase().includes(q)) {
        return false
      }
      if (empSourceFilter === 'need_action') return e.needsHrAction
      if (empSourceFilter !== 'all') return e.source === empSourceFilter
      return true
    })
  }, [data?.employees, empSearch, empSourceFilter])

  const handleSyncSite = async () => {
    setSyncing(true)
    setBanner(null)
    try {
      const res = await fetch(`/api/payroll/management/${siteId}/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ monthKey: monthParam }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Gagal sync site')
      await mutate()
      setBanner({
        type: 'success',
        text: `Sync App selesai: ${json.syncedCount} karyawan dihitung ulang${json.skippedProtectedCount > 0 ? `, ${json.skippedProtectedCount} baris Edited/Excel dipertahankan` : ''}.`,
      })
    } catch (e) {
      setBanner({ type: 'error', text: e instanceof Error ? e.message : 'Gagal sync site.' })
    } finally {
      setSyncing(false)
    }
  }

  const handleSaveCutoff = async () => {
    setSavingCutoff(true)
    setBanner(null)
    try {
      const res = await fetch(`/api/payroll/management/${siteId}/cutoff`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cutoffDay: cutoffDraft, monthKey: monthParam }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Gagal update cut-off')
      setCutoffOpen(false)
      await mutate()
      setBanner({ type: 'success', text: 'Pengaturan Cut-Off site berhasil disimpan.' })
    } catch (e) {
      setBanner({ type: 'error', text: e instanceof Error ? e.message : 'Gagal update cut-off.' })
    } finally {
      setSavingCutoff(false)
    }
  }

  const openEditModal = (emp: SiteEmployeeCalculation) => {
    setEditingEmployee(emp)
    setEditForm({
      effectiveDays: emp.effectiveDays,
      presentDays: emp.presentDays,
      alphaDays: emp.alphaDays,
      baseSalary: emp.baseSalary,
      positionAllowance: emp.positionAllowance,
      earningsAmount: emp.earningsAmount,
      overtimeEarnings: emp.overtimeEarnings,
      totalDeductions: emp.totalDeductions,
      note: '',
    })
  }

  const handleSaveEmployeeEdit = async () => {
    if (!editingEmployee) return
    setSavingEdit(true)
    setBanner(null)
    try {
      const res = await fetch(
        `/api/payroll/management/${siteId}/employees/${editingEmployee.userId}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            monthKey: monthParam,
            ...editForm,
          }),
        },
      )
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Gagal menyimpan edit karyawan')
      setEditingEmployee(null)
      await mutate()
      setBanner({
        type: 'success',
        text: `Data ${editingEmployee.name} disimpan (source = edited) sehingga terlindung dari Sync App.`,
      })
    } catch (e) {
      setBanner({ type: 'error', text: e instanceof Error ? e.message : 'Gagal edit karyawan.' })
    } finally {
      setSavingEdit(false)
    }
  }

  const handleToggleSiteRule = async (params: {
    kind: 'earning' | 'deduction'
    ruleId: string
    enabled: boolean
    positionId?: string | null
  }) => {
    setBanner(null)
    try {
      const res = await fetch(`/api/payroll/management/${siteId}/rules`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...params, monthKey: monthParam }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Gagal update rule site')
      await mutate()
    } catch (e) {
      setBanner({ type: 'error', text: e instanceof Error ? e.message : 'Gagal update rule site.' })
    }
  }

  const handleAddAdjustment = async () => {
    const amount = Number(adjForm.amount)
    if (!adjForm.userId || !Number.isFinite(amount) || amount <= 0 || !adjForm.reason.trim()) {
      setBanner({ type: 'error', text: 'Lengkapi karyawan, nominal (> 0), dan alasan adjustment.' })
      return
    }
    setSavingAdj(true)
    setBanner(null)
    try {
      const res = await fetch(`/api/payroll/management/${siteId}/adjustments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: adjForm.userId,
          category: adjForm.category,
          amount,
          reason: adjForm.reason.trim(),
          monthKey: monthParam,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Gagal menambah adjustment')
      setAddAdjOpen(false)
      setAdjForm({ userId: '', category: 'bonus', amount: '', reason: '' })
      await mutate()
      setBanner({ type: 'success', text: 'Adjustment berhasil ditambahkan dan payroll dihitung ulang.' })
    } catch (e) {
      setBanner({ type: 'error', text: e instanceof Error ? e.message : 'Gagal menambah adjustment.' })
    } finally {
      setSavingAdj(false)
    }
  }

  const handleDeleteAdjustment = async (id: string) => {
    setBanner(null)
    try {
      const res = await fetch(
        `/api/payroll/management/${siteId}/adjustments?id=${encodeURIComponent(id)}&month=${encodeURIComponent(monthParam)}`,
        { method: 'DELETE' },
      )
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Gagal menghapus adjustment')
      await mutate()
      setBanner({ type: 'success', text: 'Adjustment dihapus dan payroll diperbarui.' })
    } catch (e) {
      setBanner({ type: 'error', text: e instanceof Error ? e.message : 'Gagal menghapus adjustment.' })
    }
  }

  const handleDownloadTemplate = () => {
    if (!data) return
    const headers = [
      'employeeCode',
      'name',
      'effectiveDays',
      'presentDays',
      'alphaDays',
      'baseSalary',
      'overtimeEarnings',
      'earningsAmount',
      'totalDeductions',
    ]
    const safeCsv = (v: string) => {
      const neutralized = /^[=+\-@\t\r]/.test(v.trimStart()) ? `'${v}` : v
      return `"${neutralized.replace(/"/g, '""')}"`
    }
    const rows = data.employees.map((e) => [
      safeCsv(e.employeeCode ?? ''),
      safeCsv(e.name),
      e.effectiveDays,
      e.presentDays,
      e.alphaDays,
      e.baseSalary,
      e.overtimeEarnings,
      e.earningsAmount,
      e.totalDeductions,
    ])
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `template-payroll-${data.site.code}-${data.period.monthKey}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const parseCsvLine = (line: string, delim: string): string[] => {
    if (delim === '\t') {
      return line.split('\t').map((c) => c.trim().replace(/^"|"$/g, '').replace(/""/g, '"'))
    }
    const cols: string[] = []
    let cur = ''
    let inQuotes = false
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"'
          i++
        } else if (ch === '"') {
          inQuotes = false
        } else {
          cur += ch
        }
      } else if (ch === '"') {
        inQuotes = true
      } else if (ch === delim) {
        cols.push(cur.trim())
        cur = ''
      } else {
        cur += ch
      }
    }
    cols.push(cur.trim())
    return cols
  }

  const handleImportSubmit = async () => {
    const lines = importText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
    if (lines.length < 2) {
      setBanner({ type: 'error', text: 'Tempel minimal 1 baris header dan 1 baris data CSV/Excel.' })
      return
    }
    const delim = lines[0].includes('\t') ? '\t' : ','
    const headers = parseCsvLine(lines[0], delim)
    const rows = lines.slice(1).map((line) => {
      const cols = parseCsvLine(line, delim)
      const obj: Record<string, string | number> = {}
      headers.forEach((h, idx) => {
        const val = cols[idx] ?? ''
        if (
          [
            'effectiveDays',
            'presentDays',
            'alphaDays',
            'baseSalary',
            'overtimeEarnings',
            'earningsAmount',
            'totalDeductions',
          ].includes(h)
        ) {
          if (val !== '') {
            const num = Number(val)
            if (Number.isFinite(num)) obj[h] = num
          }
        } else if (val !== '') {
          obj[h] = val
        }
      })
      return obj
    })

    setImporting(true)
    setBanner(null)
    try {
      const res = await fetch(`/api/payroll/management/${siteId}/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ monthKey: monthParam, rows }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Gagal import data')
      setImportOpen(false)
      setImportText('')
      await mutate()
      setBanner({
        type: 'success',
        text: `Import berhasil: ${json.importedCount} karyawan diperbarui (source = excel)${json.skippedCount > 0 ? `, ${json.skippedCount} baris dilewati` : ''}.`,
      })
    } catch (e) {
      setBanner({ type: 'error', text: e instanceof Error ? e.message : 'Gagal import data.' })
    } finally {
      setImporting(false)
    }
  }

  const handleAcknowledgeIssues = async (issueIds: string[], note?: string) => {
    setBanner(null)
    try {
      const res = await fetch(`/api/payroll/management/${siteId}/acknowledge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ issueIds, note, monthKey: monthParam }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Gagal konfirmasi issue')
      await mutate()
      setBanner({ type: 'success', text: 'Konfirmasi HR tersimpan dan dicatat di Audit Log.' })
    } catch (e) {
      setBanner({ type: 'error', text: e instanceof Error ? e.message : 'Gagal konfirmasi issue.' })
    }
  }

  const handleFinalizeLock = async () => {
    setLocking(true)
    setBanner(null)
    try {
      const res = await fetch(`/api/payroll/management/${siteId}/lock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ monthKey: monthParam }),
      })
      const json = await res.json()
      if (!res.ok) {
        setLockModalOpen(false)
        if (res.status === 409 && json.unacknowledgedIssues) {
          setActiveTab('validation')
        }
        throw new Error(json.error ?? 'Gagal Finalize & Lock')
      }
      setLockModalOpen(false)
      await mutate()
      setBanner({
        type: 'success',
        text: 'Periode berhasil di-Finalize & Lock. Data sekarang terlindung dari perubahan backdate.',
      })
    } catch (e) {
      setBanner({ type: 'error', text: e instanceof Error ? e.message : 'Gagal Finalize & Lock.' })
    } finally {
      setLocking(false)
    }
  }

  if (isLoading) {
    return (
      <div className="py-12 text-center text-sm text-muted-foreground">
        Memuat detail payroll site...
      </div>
    )
  }

  if (error || !data) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" onClick={() => router.push('/payroll/management')}>
          <ArrowLeft className="mr-1.5 h-4 w-4" />
          Kembali ke Payroll Management
        </Button>
        <Card className="border-destructive/30">
          <CardContent className="py-8 text-sm text-destructive">
            {error?.message ?? 'Data site tidak ditemukan.'}
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="space-y-1">
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2 h-8 px-2 text-muted-foreground"
            onClick={() => router.push('/payroll/management')}
          >
            <ArrowLeft className="mr-1.5 h-4 w-4" />
            Kembali ke List Site
          </Button>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight">{data.site.name}</h1>
            <Badge variant="outline">{data.site.code}</Badge>
            {isLocked ? (
              <Badge className="bg-emerald-600 text-white">
                <Lock className="mr-1 h-3 w-3" />
                Finalized & Locked
              </Badge>
            ) : (
              <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800">
                Draft · {data.period.monthLabel}
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            Periode {data.period.monthLabel} ({data.period.cutoffRange}) · Cut-off {data.period.cutoffLabel}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={isLocked}
            onClick={() => {
              setCutoffDraft(data.site.cutoffDay)
              setCutoffOpen(true)
            }}
          >
            <CalendarClock className="mr-1.5 h-4 w-4" />
            Set Cut-Off
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={isLocked || syncing}
            onClick={handleSyncSite}
          >
            <RefreshCw className={`mr-1.5 h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Syncing...' : 'Sync App'}
          </Button>
          <Button
            size="sm"
            disabled={isLocked}
            onClick={() => setLockModalOpen(true)}
          >
            <Lock className="mr-1.5 h-4 w-4" />
            {isLocked ? 'Locked' : 'Finalize & Lock'}
          </Button>
        </div>
      </div>

      <MetricStrip
        items={[
          { label: 'Karyawan', value: `${totals.employees}` },
          { label: 'Gross Payroll', value: formatCurrency(totals.gross) },
          { label: 'Total Potongan', value: formatCurrency(totals.deductions) },
          { label: 'Net Payroll', value: formatCurrency(totals.net) },
          {
            label: 'Need Action HR',
            value: `${unacknowledgedIssues.length}`,
            tone: unacknowledgedIssues.length > 0 ? 'warning' : 'success',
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
          <button type="button" className="text-xs underline" onClick={() => setBanner(null)}>
            Tutup
          </button>
        </div>
      )}

      {/* 6 Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="flex h-auto flex-wrap justify-start gap-1 bg-muted p-1">
          <TabsTrigger value="summary">Site Summary</TabsTrigger>
          <TabsTrigger value="employees">Employee Payroll</TabsTrigger>
          <TabsTrigger value="adjustments">Adjustments</TabsTrigger>
          <TabsTrigger value="validation" className="gap-1.5">
            Issues & Validation
            {unacknowledgedIssues.length > 0 && (
              <span className="rounded-full bg-amber-500 px-1.5 py-0.2 text-[10px] font-semibold text-white">
                {unacknowledgedIssues.length}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="audit">Audit Log</TabsTrigger>
          <TabsTrigger value="lock">Finalize & Lock</TabsTrigger>
        </TabsList>

        {/* 1. Site Summary */}
        <TabsContent value="summary" className="space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Total Base Salary</CardDescription>
                <CardTitle className="text-xl tabular-nums">{formatCurrency(totals.base)}</CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Overtime + Allowance</CardDescription>
                <CardTitle className="text-xl tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatCurrency(totals.overtime + totals.allowances)}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Alpha & Deductions</CardDescription>
                <CardTitle className="text-xl tabular-nums text-red-600 dark:text-red-400">
                  -{formatCurrency(totals.deductions)}
                </CardTitle>
              </CardHeader>
            </Card>
          </div>

          {unacknowledgedIssues.length > 0 && (
            <Card className="border-amber-300 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/20">
              <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2.5 text-sm">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div>
                    <span className="font-semibold">
                      {unacknowledgedIssues.length} item di Issues & Validation menunggu konfirmasi HR.
                    </span>{' '}
                    <span className="text-muted-foreground">
                      Silakan review sebelum melakukan Finalize & Lock.
                    </span>
                  </div>
                </div>
                <Button size="sm" variant="outline" onClick={() => setActiveTab('validation')}>
                  Review Issues & Validation
                </Button>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* 2. Employee Payroll */}
        <TabsContent value="employees" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="text-base">Employee Payroll ({filteredEmployees.length})</CardTitle>
                <CardDescription>
                  Baris bertanda Edited atau Excel tetap aman saat Sync App dijalankan.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" onClick={handleDownloadTemplate}>
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                  Download Template
                </Button>
                <Button size="sm" disabled={isLocked} onClick={() => setImportOpen(true)}>
                  <Upload className="mr-1.5 h-3.5 w-3.5" />
                  Import Excel / CSV
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative w-full sm:max-w-xs">
                  <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    value={empSearch}
                    onChange={(e) => setEmpSearch(e.target.value)}
                    placeholder="Cari nama atau NIK..."
                    className="pl-8"
                  />
                </div>
                <Select value={empSourceFilter} onValueChange={setEmpSourceFilter}>
                  <SelectTrigger className="w-[180px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Semua Karyawan</SelectItem>
                    <SelectItem value="auto">Source: Auto</SelectItem>
                    <SelectItem value="edited">Source: Edited</SelectItem>
                    <SelectItem value="excel">Source: Excel</SelectItem>
                    <SelectItem value="need_action">Need Action HR</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="overflow-x-auto rounded-lg border">
                <Table className="min-w-[980px]">
                  <TableHeader className="bg-muted/40">
                    <TableRow>
                      <TableHead>Employee</TableHead>
                      <TableHead>Position</TableHead>
                      <TableHead className="text-center">Attendance</TableHead>
                      <TableHead className="text-right">Base Salary</TableHead>
                      <TableHead className="text-right">Overtime</TableHead>
                      <TableHead className="text-right">Allowance</TableHead>
                      <TableHead className="text-right">Deductions</TableHead>
                      <TableHead className="text-right">Net Pay</TableHead>
                      <TableHead className="text-center">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredEmployees.map((emp) => (
                      <TableRow key={emp.userId}>
                        <TableCell>
                          <div className="font-medium">{emp.name}</div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                            {emp.employeeCode && <span>{emp.employeeCode}</span>}
                            {emp.source !== 'auto' && (
                              <span className="rounded bg-muted px-1.5 py-0.2 font-medium text-foreground">
                                {emp.source === 'edited' ? 'Edited' : 'Excel'}
                              </span>
                            )}
                            {emp.isNewHire && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.2 text-amber-800">
                                New Hire
                              </span>
                            )}
                            {emp.needsHrAction && (
                              <span className="text-amber-700 dark:text-amber-400">
                                · Need Action
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">{emp.position}</TableCell>
                        <TableCell className="text-center text-sm tabular-nums">
                          <div>
                            {emp.presentDays}/{emp.effectiveDays}
                          </div>
                          {emp.alphaDays > 0 && (
                            <div className="text-[11px] text-red-600">Alpha: {emp.alphaDays}</div>
                          )}
                        </TableCell>
                        <TableCell className="text-right text-sm tabular-nums">
                          {formatCurrency(emp.baseSalary)}
                        </TableCell>
                        <TableCell className="text-right text-sm tabular-nums text-emerald-700 dark:text-emerald-400">
                          {formatCurrency(emp.overtimeEarnings)}
                        </TableCell>
                        <TableCell className="text-right text-sm tabular-nums text-emerald-700 dark:text-emerald-400">
                          {formatCurrency(emp.positionAllowance + emp.earningsAmount)}
                        </TableCell>
                        <TableCell className="text-right text-sm tabular-nums text-red-600 dark:text-red-400">
                          {formatCurrency(emp.alphaDeduction + emp.totalDeductions)}
                        </TableCell>
                        <TableCell className="text-right text-sm font-semibold tabular-nums">
                          {formatCurrency(emp.netPay)}
                        </TableCell>
                        <TableCell className="text-center">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Lihat rincian ${emp.name}`}
                              onClick={() => setViewingEmployee(emp)}
                            >
                              <Eye className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              disabled={isLocked}
                              aria-label={`Edit payroll ${emp.name}`}
                              onClick={() => openEditModal(emp)}
                            >
                              <Edit className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* 3. Adjustments (Combined Site Rules + Individual) */}
        <TabsContent value="adjustments">
          <SiteAdjustmentsTab
            data={data}
            isLocked={isLocked}
            onToggleSiteRule={handleToggleSiteRule}
            onOpenAddAdjustment={() => setAddAdjOpen(true)}
            onDeleteAdjustment={handleDeleteAdjustment}
          />
        </TabsContent>

        {/* 4. Issues & Validation */}
        <TabsContent value="validation">
          <SiteValidationTab
            issues={data.issues}
            isLocked={isLocked}
            onAcknowledge={handleAcknowledgeIssues}
            onGoToEmployees={() => setActiveTab('employees')}
          />
        </TabsContent>

        {/* 5. Audit Log */}
        <TabsContent value="audit">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Audit Log</CardTitle>
              <CardDescription>
                Riwayat sinkronisasi, perubahan aturan site, edit manual, konfirmasi HR, dan penguncian periode.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {data.auditLogs.length === 0 ? (
                <div className="px-6 py-6 text-sm text-muted-foreground">
                  Belum ada aktivitas tercatat untuk periode ini.
                </div>
              ) : (
                <div className="divide-y border-t">
                  {data.auditLogs.map((log) => (
                    <div
                      key={log.id}
                      className="flex flex-col gap-1 px-6 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <Badge variant="outline" className="text-[10px]">
                            {log.action}
                          </Badge>
                          <span className="text-xs font-medium text-muted-foreground">
                            {log.actorName}
                          </span>
                        </div>
                        <p className="text-sm">{log.summary}</p>
                      </div>
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        {new Date(log.timestamp).toLocaleString('id-ID')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 6. Finalize & Lock */}
        <TabsContent value="lock">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Finalize & Lock Periode</CardTitle>
              <CardDescription>
                Mengunci perhitungan gaji periode {data.period.monthLabel} agar siap terbit ke slip gaji dan terlindung dari perubahan backdate.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {isLocked ? (
                <div className="flex items-center gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="h-5 w-5 shrink-0" />
                  <div>
                    Periode sudah di-Finalize & Lock pada{' '}
                    {data.period.lockedAt
                      ? new Date(data.period.lockedAt).toLocaleString('id-ID')
                      : '-'}
                    .
                  </div>
                </div>
              ) : unacknowledgedIssues.length > 0 ? (
                <div className="space-y-3 rounded-lg border border-amber-300 bg-amber-50/70 p-4 dark:border-amber-800 dark:bg-amber-950/20">
                  <div className="flex items-start gap-2.5 text-sm">
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                    <div className="space-y-1">
                      <div className="font-semibold">
                        Finalize & Lock ditahan sementara ({unacknowledgedIssues.length} issue belum dikonfirmasi HR)
                      </div>
                      <p className="text-muted-foreground">
                        Silakan buka dan baca daftar warning di bawah pada tab Issues & Validation. Setelah Anda klik konfirmasi, tombol Finalize & Lock akan langsung aktif.
                      </p>
                    </div>
                  </div>
                  <ul className="list-disc space-y-1 pl-9 text-sm text-muted-foreground">
                    {unacknowledgedIssues.map((iss) => (
                      <li key={iss.id}>{iss.title}</li>
                    ))}
                  </ul>
                  <div className="pl-7">
                    <Button size="sm" onClick={() => setActiveTab('validation')}>
                      Review di Issues & Validation
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-0.5 text-sm">
                    <div className="font-semibold">Siap untuk Finalize & Lock</div>
                    <p className="text-muted-foreground">
                      Semua validasi sudah aman / dikonfirmasi HR. Total Net Payroll: {formatCurrency(totals.net)}.
                    </p>
                  </div>
                  <Button onClick={() => setLockModalOpen(true)}>
                    <Lock className="mr-1.5 h-4 w-4" />
                    Finalize & Lock Sekarang
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Modal: Set Cut-Off */}
      <Dialog open={cutoffOpen} onOpenChange={setCutoffOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Set Cut-Off Date — {data.site.name}</DialogTitle>
            <DialogDescription>
              Perubahan tanggal cut-off menentukan rentang tanggal absensi & jadwal yang ditarik untuk site ini.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label>Pilih Siklus Cut-Off</Label>
            <Select
              value={cutoffDraft}
              onValueChange={(v) => setCutoffDraft(v as CutoffDayValue)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {cutoffOptions.map((c) => (
                  <SelectItem key={c.value} value={c.value}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCutoffOpen(false)}>
              Batal
            </Button>
            <Button disabled={savingCutoff} onClick={handleSaveCutoff}>
              {savingCutoff ? 'Menyimpan...' : 'Simpan Cut-Off'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: View Breakdown */}
      <Dialog open={Boolean(viewingEmployee)} onOpenChange={(o) => !o && setViewingEmployee(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{viewingEmployee?.name}</DialogTitle>
            <DialogDescription>
              {viewingEmployee?.position} · {viewingEmployee?.presentDays}/{viewingEmployee?.effectiveDays} hari hadir
              {viewingEmployee && viewingEmployee.alphaDays > 0 ? ` · Alpha ${viewingEmployee.alphaDays} hari` : ''}
            </DialogDescription>
          </DialogHeader>
          {viewingEmployee && (
            <div className="space-y-3 text-sm">
              <div className="space-y-1 rounded-lg border p-3">
                <div className="flex justify-between">
                  <span>Base Salary</span>
                  <span className="tabular-nums font-medium">{formatCurrency(viewingEmployee.baseSalary)}</span>
                </div>
                {viewingEmployee.positionAllowance > 0 && (
                  <div className="flex justify-between">
                    <span>Position Allowance</span>
                    <span className="tabular-nums text-emerald-700">+{formatCurrency(viewingEmployee.positionAllowance)}</span>
                  </div>
                )}
                {viewingEmployee.earningsSnapshot.map((es) => (
                  <div key={es.ruleId} className="flex justify-between text-muted-foreground">
                    <span>{es.name}</span>
                    <span className="tabular-nums text-emerald-700">+{formatCurrency(es.calculatedAmount)}</span>
                  </div>
                ))}
                {viewingEmployee.overtimeEarnings > 0 && (
                  <div className="flex justify-between">
                    <span>
                      Overtime (Fixed {viewingEmployee.fixedOtHours}j · Libur {viewingEmployee.holidayOtHours}j · BKO {viewingEmployee.bkoOtHours}j)
                    </span>
                    <span className="tabular-nums text-emerald-700">+{formatCurrency(viewingEmployee.overtimeEarnings)}</span>
                  </div>
                )}
                {viewingEmployee.bonusAmount > 0 && (
                  <div className="flex justify-between">
                    <span>Bonus / Adjustment</span>
                    <span className="tabular-nums text-emerald-700">+{formatCurrency(viewingEmployee.bonusAmount)}</span>
                  </div>
                )}
              </div>

              <div className="space-y-1 rounded-lg border p-3">
                {viewingEmployee.alphaDeduction > 0 && (
                  <div className="flex justify-between text-red-600">
                    <span>Potongan Alpha ({viewingEmployee.alphaDays} hari)</span>
                    <span className="tabular-nums">-{formatCurrency(viewingEmployee.alphaDeduction)}</span>
                  </div>
                )}
                {(viewingEmployee.deductionsSnapshot?.items ?? []).map((ds) => (
                  <div key={ds.ruleId} className="flex justify-between text-red-600">
                    <span>
                      {ds.name} ({ds.deductionType === 'percentage' ? `${ds.value}%` : 'Fixed'})
                    </span>
                    <span className="tabular-nums">-{formatCurrency(ds.calculatedAmount)}</span>
                  </div>
                ))}
                {(viewingEmployee.deductionsSnapshot?.adjustmentDeduction ?? 0) > 0 && (
                  <div className="flex justify-between text-red-600">
                    <span>Potongan Adjustment Satuan</span>
                    <span className="tabular-nums">
                      -{formatCurrency(viewingEmployee.deductionsSnapshot.adjustmentDeduction ?? 0)}
                    </span>
                  </div>
                )}
                {viewingEmployee.alphaDeduction === 0 && viewingEmployee.totalDeductions === 0 && (
                  <div className="text-muted-foreground">Tidak ada potongan di periode ini.</div>
                )}
              </div>

              <div className="flex justify-between border-t pt-2 text-base font-semibold">
                <span>Net Pay</span>
                <span className="tabular-nums">{formatCurrency(viewingEmployee.netPay)}</span>
              </div>
              {viewingEmployee.hrActionNote && (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  Catatan: {viewingEmployee.hrActionNote}
                </p>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal: Edit Employee Payroll */}
      <Dialog open={Boolean(editingEmployee)} onOpenChange={(o) => !o && setEditingEmployee(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit Payroll — {editingEmployee?.name}</DialogTitle>
            <DialogDescription>
              Baris yang diedit manual ditandai sebagai Edited dan tidak akan tertimpa oleh Sync App.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label>Effective Days</Label>
              <Input
                type="number"
                value={editForm.effectiveDays}
                onChange={(e) => setEditForm((f) => ({ ...f, effectiveDays: Number(e.target.value) }))}
              />
            </div>
            <div className="space-y-1">
              <Label>Present Days</Label>
              <Input
                type="number"
                value={editForm.presentDays}
                onChange={(e) => setEditForm((f) => ({ ...f, presentDays: Number(e.target.value) }))}
              />
            </div>
            <div className="space-y-1">
              <Label>Alpha Days</Label>
              <Input
                type="number"
                value={editForm.alphaDays}
                onChange={(e) => setEditForm((f) => ({ ...f, alphaDays: Number(e.target.value) }))}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Base Salary</Label>
              <Input
                type="number"
                value={editForm.baseSalary}
                onChange={(e) => setEditForm((f) => ({ ...f, baseSalary: Number(e.target.value) }))}
              />
            </div>
            <div className="space-y-1">
              <Label>Position Allowance</Label>
              <Input
                type="number"
                value={editForm.positionAllowance}
                onChange={(e) => setEditForm((f) => ({ ...f, positionAllowance: Number(e.target.value) }))}
              />
            </div>
            <div className="space-y-1">
              <Label>Site Earnings</Label>
              <Input
                type="number"
                value={editForm.earningsAmount}
                onChange={(e) => setEditForm((f) => ({ ...f, earningsAmount: Number(e.target.value) }))}
              />
            </div>
            <div className="space-y-1">
              <Label>Overtime</Label>
              <Input
                type="number"
                value={editForm.overtimeEarnings}
                onChange={(e) => setEditForm((f) => ({ ...f, overtimeEarnings: Number(e.target.value) }))}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Total Deductions (non-Alpha)</Label>
              <Input
                type="number"
                value={editForm.totalDeductions}
                onChange={(e) => setEditForm((f) => ({ ...f, totalDeductions: Number(e.target.value) }))}
              />
            </div>
            <div className="space-y-1">
              <Label>Catatan Edit (opsional)</Label>
              <Input
                value={editForm.note}
                onChange={(e) => setEditForm((f) => ({ ...f, note: e.target.value }))}
                placeholder="Alasan edit manual..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingEmployee(null)}>
              Batal
            </Button>
            <Button disabled={savingEdit} onClick={handleSaveEmployeeEdit}>
              {savingEdit ? 'Menyimpan...' : 'Simpan Perubahan'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Add Individual Adjustment */}
      <Dialog open={addAdjOpen} onOpenChange={setAddAdjOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Individual Adjustment</DialogTitle>
            <DialogDescription>
              Tambahkan bonus, lembur tambahan, atau potongan khusus untuk karyawan tertentu.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div className="space-y-1">
              <Label>Karyawan</Label>
              <Select
                value={adjForm.userId}
                onValueChange={(v) => setAdjForm((f) => ({ ...f, userId: v }))}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Pilih karyawan..." />
                </SelectTrigger>
                <SelectContent>
                  {data.employees.map((e) => (
                    <SelectItem key={e.userId} value={e.userId}>
                      {e.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Kategori</Label>
                <Select
                  value={adjForm.category}
                  onValueChange={(v) =>
                    setAdjForm((f) => ({ ...f, category: v as 'bonus' | 'overtime' | 'deduction' }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="bonus">Bonus</SelectItem>
                    <SelectItem value="overtime">Overtime</SelectItem>
                    <SelectItem value="deduction">Deduction (Potongan)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Nominal (Rp)</Label>
                <Input
                  type="number"
                  value={adjForm.amount}
                  onChange={(e) => setAdjForm((f) => ({ ...f, amount: e.target.value }))}
                  placeholder="150000"
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Alasan / Keterangan</Label>
              <Input
                value={adjForm.reason}
                onChange={(e) => setAdjForm((f) => ({ ...f, reason: e.target.value }))}
                placeholder="Mis. Bonus kehadiran penuh atau cicilan kasbon"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddAdjOpen(false)}>
              Batal
            </Button>
            <Button disabled={savingAdj} onClick={handleAddAdjustment}>
              {savingAdj ? 'Menyimpan...' : 'Simpan Adjustment'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Import Excel / CSV */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Import Excel / CSV — {data.site.name}</DialogTitle>
            <DialogDescription>
              Download Template terlebih dahulu, edit di Excel, lalu paste isi CSV/TSV di bawah ini (atau pilih file .csv). Baris yang diimport ditandai sebagai Excel dan tidak akan tertimpa oleh Sync App.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input
              type="file"
              accept=".csv,.txt"
              onChange={async (e) => {
                const file = e.target.files?.[0]
                if (!file) return
                setImportText(await file.text())
              }}
            />
            <Textarea
              rows={8}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder="employeeCode,name,effectiveDays,presentDays,alphaDays,baseSalary,overtimeEarnings,earningsAmount,totalDeductions"
              className="font-mono text-xs"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setImportOpen(false)}>
              Batal
            </Button>
            <Button disabled={importing} onClick={handleImportSubmit}>
              {importing ? 'Mengimport...' : 'Proses Import'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Finalize & Lock Confirmation */}
      <Dialog open={lockModalOpen} onOpenChange={setLockModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Finalize & Lock {data.period.monthLabel}?</DialogTitle>
            <DialogDescription>
              {unacknowledgedIssues.length > 0
                ? `Masih ada ${unacknowledgedIssues.length} item di Issues & Validation yang belum dibaca & dikonfirmasi HR.`
                : `Setelah di-Lock, semua perhitungan payroll untuk ${data.site.name} akan dikunci dan tidak dapat diubah oleh Sync App maupun edit manual.`}
            </DialogDescription>
          </DialogHeader>
          {unacknowledgedIssues.length > 0 ? (
            <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">
              <div className="font-medium text-amber-900">Issue yang perlu direview terlebih dahulu:</div>
              <ul className="list-disc space-y-1 pl-5 text-amber-800">
                {unacknowledgedIssues.map((i) => (
                  <li key={i.id}>{i.title}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setLockModalOpen(false)}>
              Batal
            </Button>
            {unacknowledgedIssues.length > 0 ? (
              <Button
                onClick={() => {
                  setLockModalOpen(false)
                  setActiveTab('validation')
                }}
              >
                Buka Issues & Validation
              </Button>
            ) : (
              <Button disabled={locking} onClick={handleFinalizeLock}>
                {locking ? 'Mengunci...' : 'Ya, Finalize & Lock'}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
