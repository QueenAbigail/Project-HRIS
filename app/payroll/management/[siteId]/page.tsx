'use client'

import { use, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import useSWR from 'swr'
import { toast } from 'sonner'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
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
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Edit,
  Eye,
  FileSpreadsheet,
  Lock,
  MoreHorizontal,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react'
import { cn, formatCurrency } from '@/lib/utils'
import {
  CUTOFF_NUMERIC_DAYS,
  formatCutoffLabel,
  previewStitchedCutoffRange,
} from '@/lib/payroll-cutoff'
import { SiteRulesTab } from '@/components/payroll/management/site-rules-tab'
import { SiteAdjustmentsTab } from '@/components/payroll/management/site-adjustments-tab'
import { SiteValidationTab } from '@/components/payroll/management/site-validation-tab'
import {
  AddAdjustmentDialog,
  type AdjustmentFormState,
} from '@/components/payroll/management/add-adjustment-dialog'
import type {
  CutoffDayValue,
  SiteDetailResponse,
  SiteEmployeeCalculation,
  SiteIssueItem,
} from '@/components/payroll/management/site-detail-api-types'

const fetcher = async (url: string) => {
  const res = await fetch(url)
  const json = await res.json()
  if (!res.ok) throw new Error(json.error ?? 'Gagal memuat detail payroll site')
  return json as SiteDetailResponse
}

const sourceBadgeMeta: Record<
  SiteEmployeeCalculation['source'],
  { label: string; className: string }
> = {
  auto: {
    label: 'Auto',
    className: 'border-slate-200 bg-slate-50 text-slate-600',
  },
  edited: {
    label: 'Edited',
    className: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  excel: {
    label: 'Excel',
    className: 'border-blue-200 bg-blue-50 text-blue-700',
  },
}

interface ParsedImportRow {
  employeeCode?: string
  name?: string
  effectiveDays?: number
  presentDays?: number
  alphaDays?: number
  baseSalary?: number
  overtimeEarnings?: number
  earningsAmount?: number
  totalDeductions?: number
}

function previewCutoffWindow(
  cutoffDay: CutoffDayValue,
  monthKey: string,
  prevEndDateIso?: string | null,
): { rangeLabel: string; isStitchedTransition: boolean; totalDays: number } {
  try {
    return previewStitchedCutoffRange(cutoffDay, monthKey, prevEndDateIso)
  } catch {
    return { rangeLabel: '-', isStitchedTransition: false, totalDays: 0 }
  }
}

function pickNumber(raw: Record<string, unknown>, keys: string[]): number | undefined {
  for (const key of keys) {
    const foundKey = Object.keys(raw).find(
      (k) => k.trim().toLowerCase().replace(/[\s_-]+/g, '') === key.toLowerCase(),
    )
    if (!foundKey) continue
    const val = raw[foundKey]
    if (val === undefined || val === null || val === '') continue
    const num = Number(String(val).replace(/[^\d.-]/g, ''))
    if (Number.isFinite(num) && num >= 0) return Math.round(num)
  }
  return undefined
}

function pickString(raw: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const foundKey = Object.keys(raw).find(
      (k) => k.trim().toLowerCase().replace(/[\s_-]+/g, '') === key.toLowerCase(),
    )
    if (!foundKey) continue
    const val = raw[foundKey]
    if (val === undefined || val === null) continue
    const str = String(val).trim()
    if (str) return str
  }
  return undefined
}

export default function SitePayrollDetailsPage({
  params,
}: {
  params: Promise<{ siteId: string }>
}) {
  const { siteId } = use(params)
  const router = useRouter()
  const searchParams = useSearchParams()
  const monthParam = searchParams.get('month')

  const apiUrl = monthParam
    ? `/api/payroll/management/${siteId}?month=${encodeURIComponent(monthParam)}`
    : `/api/payroll/management/${siteId}`
  const { data, error, isLoading, mutate } = useSWR(apiUrl, fetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 30_000,
  })
  const backgroundSyncKeyRef = useRef<string | null>(null)

  useEffect(() => {
    if (!data?.needsBackgroundSync || data.period.isLocked) return
    const syncKey = `${siteId}:${data.period.monthKey}:${data.lastSyncedAt ?? 'initial'}`
    if (backgroundSyncKeyRef.current === syncKey) return
    backgroundSyncKeyRef.current = syncKey

    let cancelled = false
    fetch(`/api/payroll/management/${siteId}/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ monthKey: data.period.monthKey, background: true }),
    })
      .then((res) => (res.ok ? mutate() : undefined))
      .catch(() => {
        if (!cancelled) backgroundSyncKeyRef.current = null
      })

    return () => {
      cancelled = true
    }
  }, [data?.needsBackgroundSync, data?.period.isLocked, data?.period.monthKey, data?.lastSyncedAt, siteId, mutate])

  const [activeTab, setActiveTab] = useState('employees')
  const [employeeSearch, setEmployeeSearch] = useState('')
  const [employeeFilter, setEmployeeFilter] = useState<'all' | 'new_hire' | 'manual' | 'needs_action'>('all')
  const [issueEmployeeFilter, setIssueEmployeeFilter] = useState<{
    label: string
    userIds: string[]
  } | null>(null)
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  // View Breakdown modal
  const [viewingEmployee, setViewingEmployee] = useState<SiteEmployeeCalculation | null>(null)

  // Edit Payroll modal
  const [editingEmployee, setEditingEmployee] = useState<SiteEmployeeCalculation | null>(null)
  const [editForm, setEditForm] = useState({
    effectiveDays: '26',
    presentDays: '26',
    alphaDays: '0',
    baseSalary: '0',
    positionAllowance: '0',
    earningsAmount: '0',
    overtimeEarnings: '0',
    totalDeductions: '0',
    note: '',
  })
  const [savingEdit, setSavingEdit] = useState(false)
  const [resettingEdit, setResettingEdit] = useState(false)

  // Set Cut-Off modal
  const [cutoffDialogOpen, setCutoffDialogOpen] = useState(false)
  const [draftCutoff, setDraftCutoff] = useState<CutoffDayValue>('end_of_month')
  const [draftFollowPrev, setDraftFollowPrev] = useState(true)
  const [savingCutoff, setSavingCutoff] = useState(false)

  // Excel/CSV Import modal
  const [importDialogOpen, setImportDialogOpen] = useState(false)
  const [importFileName, setImportFileName] = useState<string>('')
  const [parsedRows, setParsedRows] = useState<ParsedImportRow[]>([])
  const [excelStrategy, setExcelStrategy] = useState<'keep_edited' | 'overwrite_all'>('keep_edited')
  const [importing, setImporting] = useState(false)

  // Add Adjustment modal
  const [adjDialogOpen, setAdjDialogOpen] = useState(false)
  const [adjForm, setAdjForm] = useState<AdjustmentFormState>({
    userId: '',
    category: 'bonus',
    amount: '',
    reason: '',
  })
  const [savingAdj, setSavingAdj] = useState(false)

  // Finalize & Lock modal
  const [lockDialogOpen, setLockDialogOpen] = useState(false)
  const [locking, setLocking] = useState(false)

  const summary = useMemo(() => {
    const emps = data?.employees ?? []
    const grossPayroll = emps.reduce((s, e) => s + e.grossSalary, 0)
    const allowance = emps.reduce((s, e) => s + e.positionAllowance + e.earningsAmount, 0)
    const deductions = emps.reduce((s, e) => s + e.alphaDeduction + e.totalDeductions, 0)
    const netPayroll = emps.reduce((s, e) => s + e.netPay, 0)
    const overtime = emps.reduce((s, e) => s + e.overtimeEarnings, 0)
    return { grossPayroll, allowance, deductions, netPayroll, overtime }
  }, [data?.employees])

  const unacknowledgedIssues = useMemo(
    () => (data?.issues ?? []).filter((i) => !i.acknowledged),
    [data?.issues],
  )

  const filteredEmployees = useMemo(() => {
    let list = data?.employees ?? []
    if (issueEmployeeFilter) {
      const targetIds = new Set(issueEmployeeFilter.userIds)
      list = list.filter((emp) => targetIds.has(emp.userId))
    }
    if (employeeFilter === 'new_hire') {
      list = list.filter((emp) => emp.isNewHire)
    } else if (employeeFilter === 'manual') {
      list = list.filter((emp) => emp.source !== 'auto')
    } else if (employeeFilter === 'needs_action') {
      list = list.filter((emp) => emp.needsHrAction)
    }
    const q = employeeSearch.trim().toLowerCase()
    if (q) {
      list = list.filter(
        (emp) =>
          emp.name.toLowerCase().includes(q) ||
          (emp.employeeCode ?? '').toLowerCase().includes(q) ||
          emp.position.toLowerCase().includes(q),
      )
    }
    return list
  }, [data?.employees, employeeFilter, employeeSearch, issueEmployeeFilter])

  const hasActiveEmployeeFilter = Boolean(
    employeeSearch.trim() || employeeFilter !== 'all' || issueEmployeeFilter,
  )

  const resetEmployeeFilters = () => {
    setEmployeeSearch('')
    setEmployeeFilter('all')
    setIssueEmployeeFilter(null)
  }

  const handleGoToIssueEmployees = (issue: SiteIssueItem) => {
    setEmployeeSearch('')
    setEmployeeFilter('all')
    setIssueEmployeeFilter({
      label: issue.title,
      userIds: issue.affectedEmployees.map((e) => e.userId),
    })
    setActiveTab('employees')
  }

  const editPreview = useMemo(() => {
    if (!editingEmployee) return null
    const effectiveDays = Math.max(0, Number(editForm.effectiveDays) || 0)
    const presentDays = Math.max(0, Number(editForm.presentDays) || 0)
    const alphaDays = Math.max(0, Number(editForm.alphaDays) || 0)
    const baseSalary = Math.max(0, Number(editForm.baseSalary) || 0)
    const positionAllowance = Math.max(0, Number(editForm.positionAllowance) || 0)
    const earningsAmount = Math.max(0, Number(editForm.earningsAmount) || 0)
    const overtimeEarnings = Math.max(0, Number(editForm.overtimeEarnings) || 0)
    const totalDeductions = Math.max(0, Number(editForm.totalDeductions) || 0)

    const alphaDeduction =
      effectiveDays > 0 && alphaDays > 0 && baseSalary > 0
        ? Math.round((baseSalary / effectiveDays) * alphaDays)
        : 0
    const grossSalary =
      baseSalary +
      positionAllowance +
      earningsAmount +
      overtimeEarnings +
      editingEmployee.bonusAmount
    const netPay = Math.max(0, grossSalary - alphaDeduction - totalDeductions)

    return {
      effectiveDays,
      presentDays,
      alphaDays,
      baseSalary,
      allowance: positionAllowance + earningsAmount,
      overtimeEarnings,
      deductions: alphaDeduction + totalDeductions,
      alphaDeduction,
      netPay,
    }
  }, [editForm, editingEmployee])

  const importPreviewMatches = useMemo(() => {
    if (!data || parsedRows.length === 0) return []
    const byCode = new Map(
      data.employees
        .filter((e) => e.employeeCode)
        .map((e) => [e.employeeCode!.trim().toLowerCase(), e]),
    )
    const byName = new Map(
      data.employees.map((e) => [e.name.trim().toLowerCase(), e]),
    )
    return parsedRows.map((row, idx) => {
      const matched = row.employeeCode
        ? byCode.get(row.employeeCode.trim().toLowerCase())
        : row.name
          ? byName.get(row.name.trim().toLowerCase())
          : undefined
      return { idx, row, matched }
    })
  }, [data, parsedRows])

  const editedConflictCount = useMemo(
    () => importPreviewMatches.filter((m) => m.matched?.source === 'edited').length,
    [importPreviewMatches],
  )

  const openEditModal = (emp: SiteEmployeeCalculation) => {
    setEditingEmployee(emp)
    setEditForm({
      effectiveDays: String(emp.effectiveDays),
      presentDays: String(emp.presentDays),
      alphaDays: String(emp.alphaDays),
      baseSalary: String(emp.baseSalary),
      positionAllowance: String(emp.positionAllowance),
      earningsAmount: String(emp.earningsAmount),
      overtimeEarnings: String(emp.overtimeEarnings),
      totalDeductions: String(emp.totalDeductions),
      note: emp.hrActionNote ?? '',
    })
  }

  const handleSaveEdit = async () => {
    if (!editingEmployee || !data) return
    setSavingEdit(true)
    setBanner(null)
    try {
      const res = await fetch(
        `/api/payroll/management/${siteId}/employees/${editingEmployee.userId}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            monthKey: data.period.monthKey,
            effectiveDays: Number(editForm.effectiveDays) || 0,
            presentDays: Number(editForm.presentDays) || 0,
            alphaDays: Number(editForm.alphaDays) || 0,
            baseSalary: Number(editForm.baseSalary) || 0,
            positionAllowance: Number(editForm.positionAllowance) || 0,
            earningsAmount: Number(editForm.earningsAmount) || 0,
            overtimeEarnings: Number(editForm.overtimeEarnings) || 0,
            totalDeductions: Number(editForm.totalDeductions) || 0,
            note: editForm.note.trim() || undefined,
          }),
        },
      )
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Gagal menyimpan perubahan')
      setEditingEmployee(null)
      setBanner({
        type: 'success',
        text: `Perubahan payroll ${editingEmployee.name} tersimpan (source: Edited).`,
      })
      await mutate()
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan edit',
      })
    } finally {
      setSavingEdit(false)
    }
  }

  const handleResetToAuto = async (emp: SiteEmployeeCalculation) => {
    if (!data) return
    setResettingEdit(true)
    setBanner(null)
    try {
      const res = await fetch(
        `/api/payroll/management/${siteId}/employees/${emp.userId}?month=${encodeURIComponent(data.period.monthKey)}`,
        { method: 'DELETE' },
      )
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Gagal reset ke data absensi')
      setEditingEmployee(null)
      setBanner({
        type: 'success',
        text: `Payroll ${emp.name} di-reset kembali ke perhitungan otomatis absensi.`,
      })
      await mutate()
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal reset payroll',
      })
    } finally {
      setResettingEdit(false)
    }
  }

  const handleSaveCutoff = async () => {
    if (!data) return
    setSavingCutoff(true)
    setBanner(null)
    try {
      const res = await fetch(`/api/payroll/management/${siteId}/cutoff`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cutoffDay: draftCutoff,
          followPrevCutoff: draftFollowPrev,
          monthKey: data.period.monthKey,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Gagal menyimpan cut-off')
      setCutoffDialogOpen(false)
      setBanner({
        type: 'success',
        text: `Cut-off diupdate ke ${json.window.cutoffLabel} (${json.window.cutoffRangeLabel}).`,
      })
      await mutate()
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal update cut-off',
      })
    } finally {
      setSavingCutoff(false)
    }
  }

  const handleDownloadTemplate = async () => {
    if (!data) return
    const XLSX = await import('xlsx')
    const rows = data.employees.map((e) => ({
      employeeCode: e.employeeCode ?? '',
      name: e.name,
      effectiveDays: e.effectiveDays,
      presentDays: e.presentDays,
      alphaDays: e.alphaDays,
      baseSalary: e.baseSalary,
      overtimeEarnings: e.overtimeEarnings,
      earningsAmount: e.earningsAmount,
      totalDeductions: e.totalDeductions,
    }))
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Payroll')
    XLSX.writeFile(wb, `template-payroll-${data.site.code}-${data.period.monthKey}.xlsx`)
  }

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return
    setImportFileName(file.name)
    try {
      const [XLSX, buf] = await Promise.all([import('xlsx'), file.arrayBuffer()])
      const wb = XLSX.read(buf, { type: 'array' })
      const sheetName = wb.SheetNames[0]
      if (!sheetName) {
        setParsedRows([])
        return
      }
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], {
        defval: '',
      })
      const mapped: ParsedImportRow[] = rawRows
        .map((r) => ({
          employeeCode: pickString(r, ['employeeCode', 'nik', 'code', 'idkaryawan']),
          name: pickString(r, ['name', 'nama', 'employeename']),
          effectiveDays: pickNumber(r, ['effectiveDays', 'hariefektif', 'harikerja']),
          presentDays: pickNumber(r, ['presentDays', 'harihadir', 'hadir']),
          alphaDays: pickNumber(r, ['alphaDays', 'alpha', 'harialpha']),
          baseSalary: pickNumber(r, ['baseSalary', 'gajipokok']),
          overtimeEarnings: pickNumber(r, ['overtimeEarnings', 'overtime', 'lembur']),
          earningsAmount: pickNumber(r, ['earningsAmount', 'allowance', 'tunjangan']),
          totalDeductions: pickNumber(r, ['totalDeductions', 'deductions', 'potongan']),
        }))
        .filter((r) => Boolean(r.employeeCode || r.name))
      setParsedRows(mapped)
    } catch {
      setParsedRows([])
      setBanner({ type: 'error', text: 'File gagal dibaca. Gunakan file .xlsx, .xls, atau .csv yang valid.' })
    }
  }

  const handleImportSubmit = async () => {
    if (!data || parsedRows.length === 0) return
    setImporting(true)
    setBanner(null)
    try {
      const res = await fetch(`/api/payroll/management/${siteId}/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          monthKey: data.period.monthKey,
          strategy: excelStrategy,
          rows: parsedRows,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Import gagal')
      setImportDialogOpen(false)
      setParsedRows([])
      setImportFileName('')
      setBanner({
        type: 'success',
        text: `Import berhasil: ${json.importedCount} karyawan diperbarui${json.preservedCount > 0 ? `, ${json.preservedCount} edit manual dipertahankan` : ''}${json.skippedCount > 0 ? `, ${json.skippedCount} baris tidak cocok` : ''}.`,
      })
      await mutate()
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memproses import',
      })
    } finally {
      setImporting(false)
    }
  }

  const handleToggleSiteRule = async (params: {
    kind: 'earning' | 'deduction'
    ruleId: string
    enabled: boolean
    positionIds?: string[] | null
  }) => {
    if (!data) return
    setBanner(null)
    try {
      const res = await fetch(`/api/payroll/management/${siteId}/rules`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...params, monthKey: data.period.monthKey }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        const msg = json.error ?? 'Gagal update site rule'
        toast.error(msg)
        setBanner({ type: 'error', text: msg })
        return
      }
      const msg = 'Site rule diperbarui dan payroll karyawan otomatis dihitung ulang.'
      toast.success(msg)
      setBanner({ type: 'success', text: msg })
      await mutate()
    } catch {
      const msg = 'Koneksi terputus saat menyimpan site rule. Silakan coba lagi.'
      toast.error(msg)
      setBanner({ type: 'error', text: msg })
    }
  }

  const handleCreateAdjustment = async () => {
    if (!data || !adjForm.userId || !adjForm.amount || !adjForm.reason.trim()) return
    setSavingAdj(true)
    setBanner(null)
    try {
      const res = await fetch(`/api/payroll/management/${siteId}/adjustments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: adjForm.userId,
          category: adjForm.category,
          amount: Number(adjForm.amount),
          reason: adjForm.reason.trim(),
          monthKey: data.period.monthKey,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Gagal menambahkan adjustment')
      setAdjDialogOpen(false)
      setAdjForm({ userId: '', category: 'bonus', amount: '', reason: '' })
      setBanner({ type: 'success', text: 'Adjustment ditambahkan dan payroll diperbarui.' })
      await mutate()
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan adjustment',
      })
    } finally {
      setSavingAdj(false)
    }
  }

  const handleDeleteAdjustment = async (id: string) => {
    if (!data) return
    setBanner(null)
    const res = await fetch(`/api/payroll/management/${siteId}/adjustments?id=${id}`, {
      method: 'DELETE',
    })
    const json = await res.json()
    if (!res.ok) {
      setBanner({ type: 'error', text: json.error ?? 'Gagal menghapus adjustment' })
      return
    }
    setBanner({ type: 'success', text: 'Adjustment dihapus.' })
    await mutate()
  }

  const handleAcknowledgeIssues = async (issueIds: string[], note?: string) => {
    if (!data) return
    setBanner(null)
    const res = await fetch(`/api/payroll/management/${siteId}/acknowledge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ issueIds, note, monthKey: data.period.monthKey }),
    })
    const json = await res.json()
    if (!res.ok) {
      setBanner({ type: 'error', text: json.error ?? 'Gagal konfirmasi issue' })
      return
    }
    setBanner({ type: 'success', text: 'Issue dikonfirmasi HR.' })
    await mutate()
  }

  const handleFinalizeAndLock = async () => {
    if (!data) return
    setLocking(true)
    setBanner(null)
    try {
      const res = await fetch(`/api/payroll/management/${siteId}/lock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ monthKey: data.period.monthKey }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Gagal Finalize & Lock')
      setLockDialogOpen(false)
      setBanner({
        type: 'success',
        text: `Payroll ${data.site.name} (${data.period.monthLabel}) berhasil Finalized & Locked.`,
      })
      await mutate()
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal Finalize & Lock',
      })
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
      <div className="flex flex-col gap-4">
        <Button variant="ghost" className="w-fit" onClick={() => router.push('/payroll/management')}>
          <ArrowLeft className="mr-2 h-4 w-4" />
          Kembali ke Payroll Management
        </Button>
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error?.message ?? 'Site payroll tidak ditemukan'}</span>
        </div>
      </div>
    )
  }

  const isLocked = data.period.isLocked

  return (
    <div className="flex flex-col gap-6">
      {/* Header matching original design */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Kembali ke Payroll Management"
            onClick={() => router.push('/payroll/management')}
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{data.site.name}</h1>
            <span className="text-sm text-muted-foreground">{data.period.monthLabel}</span>
            {isLocked ? (
              <Badge className="bg-emerald-600 text-white">
                <Lock className="mr-1 h-3 w-3" />
                Finalized &amp; Locked
              </Badge>
            ) : (
              <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-800">
                Draft / Ongoing
              </Badge>
            )}
          </div>
        </div>

        {!isLocked && (
          <Button
            variant="outline"
            onClick={() => {
              setDraftCutoff(data.period.cutoffDay)
              setDraftFollowPrev(data.period.followPrevCutoff)
              setCutoffDialogOpen(true)
            }}
          >
            <SlidersHorizontal className="mr-2 h-4 w-4" />
            Set Cut-Off
          </Button>
        )}
      </div>

      {isLocked && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          <Lock className="h-4 w-4 shrink-0 text-emerald-700" />
          <span>
            Periode ini sudah Finalized &amp; Locked oleh <strong>{data.period.lockedBy ?? 'HR'}</strong>. Perubahan payroll dan rule diblokir.
          </span>
        </div>
      )}

      {banner && (
        <div
          className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-sm ${
            banner.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
          <Button variant="ghost" size="sm" onClick={() => setBanner(null)}>
            Tutup
          </Button>
        </div>
      )}

      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex flex-col gap-4">
        <TabsList className="grid h-auto w-full grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
          <TabsTrigger value="summary">Site Summary</TabsTrigger>
          <TabsTrigger value="employees">Employee Payroll</TabsTrigger>
          <TabsTrigger value="rules-adjustments">Rules &amp; Adjustments</TabsTrigger>
          <TabsTrigger value="issues">
            Issues &amp; Validation
            {unacknowledgedIssues.length > 0 && (
              <Badge variant="destructive" className="ml-1.5 h-4 px-1.5 text-[10px]">
                {unacknowledgedIssues.length}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="audit">Audit Log ({data.auditLogs.length})</TabsTrigger>
          <TabsTrigger value="finalize">Finalize &amp; Lock</TabsTrigger>
        </TabsList>

        {/* Tab 1: Site Summary */}
        <TabsContent value="summary" className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>{data.site.name} — Payroll Summary</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border p-4">
                <p className="text-sm text-muted-foreground">Gross Payroll (Base + OT)</p>
                <p className="mt-2 text-xl font-bold tabular-nums">{formatCurrency(summary.grossPayroll)}</p>
              </div>
              <div className="rounded-lg border p-4">
                <p className="text-sm text-muted-foreground">Allowance</p>
                <p className="mt-2 text-xl font-bold tabular-nums text-emerald-700">
                  {formatCurrency(summary.allowance)}
                </p>
              </div>
              <div className="rounded-lg border p-4">
                <p className="text-sm text-muted-foreground">Deductions (incl. Alpha)</p>
                <p className="mt-2 text-xl font-bold tabular-nums text-red-600">
                  -{formatCurrency(summary.deductions)}
                </p>
              </div>
              <div className="rounded-lg border p-4">
                <p className="text-sm text-muted-foreground">Total Net Pay</p>
                <p className="mt-2 text-xl font-bold tabular-nums text-emerald-700">
                  {formatCurrency(summary.netPayroll)}
                </p>
              </div>
              <div className="rounded-lg border p-4 sm:col-span-2 lg:col-span-4">
                <p className="text-sm text-muted-foreground">Jadwal Cut-Off &amp; Karyawan Aktif</p>
                <p className="mt-2 text-sm font-medium">
                  {data.period.cutoffLabel} ({data.period.cutoffRange}) · {data.employees.length} karyawan aktif · Total lembur{' '}
                  {formatCurrency(summary.overtime)}
                </p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 2: Employee Payroll (Default) */}
        <TabsContent value="employees">
          <Card>
            <CardHeader className="space-y-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-2.5">
                  <CardTitle className="text-base">Employee Payroll — {data.period.monthLabel}</CardTitle>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {hasActiveEmployeeFilter
                      ? `${filteredEmployees.length} dari ${data.employees.length} karyawan`
                      : `${data.employees.length} karyawan`}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={handleDownloadTemplate}>
                    <Download className="mr-1.5 h-4 w-4" />
                    Download Template
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isLocked}
                    onClick={() => {
                      setParsedRows([])
                      setImportFileName('')
                      setExcelStrategy('keep_edited')
                      setImportDialogOpen(true)
                    }}
                  >
                    <Upload className="mr-1.5 h-4 w-4" />
                    Import Excel
                  </Button>
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    placeholder="Cari nama, kode karyawan, atau jabatan..."
                    className="h-9 pl-9 pr-8"
                    value={employeeSearch}
                    onChange={(e) => setEmployeeSearch(e.target.value)}
                  />
                  {employeeSearch && (
                    <button
                      type="button"
                      aria-label="Hapus pencarian"
                      onClick={() => setEmployeeSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>
                <Select
                  value={employeeFilter}
                  onValueChange={(value) =>
                    setEmployeeFilter(value as 'all' | 'new_hire' | 'manual' | 'needs_action')
                  }
                >
                  <SelectTrigger className="h-9 w-full sm:w-[190px]">
                    <SelectValue placeholder="Filter karyawan" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Semua Karyawan</SelectItem>
                    <SelectItem value="new_hire">New Hire (Prorate)</SelectItem>
                    <SelectItem value="manual">Edited / Import Excel</SelectItem>
                    <SelectItem value="needs_action">Perlu Dicek HR</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {issueEmployeeFilter && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2 text-xs">
                  <span className="text-muted-foreground">
                    Menampilkan karyawan terkait issue:{' '}
                    <strong className="font-medium text-foreground">{issueEmployeeFilter.label}</strong>
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 px-2 text-xs"
                    onClick={() => setIssueEmployeeFilter(null)}
                  >
                    <X className="mr-1 size-3" />
                    Tampilkan Semua ({data.employees.length})
                  </Button>
                </div>
              )}
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto border-t">
                <Table>
                  <TableHeader className="bg-muted/40">
                    <TableRow>
                      <TableHead className="w-[185px] px-3 text-left">Employee</TableHead>
                      <TableHead className="w-[130px] px-2.5 text-center">Position</TableHead>
                      <TableHead className="w-[84px] px-2.5 text-center whitespace-nowrap">Attendance</TableHead>
                      <TableHead className="px-2.5 text-center whitespace-nowrap">Base Salary</TableHead>
                      <TableHead className="px-2.5 text-center whitespace-nowrap">Overtime</TableHead>
                      <TableHead className="px-2.5 text-center whitespace-nowrap">Allowance</TableHead>
                      <TableHead className="px-2.5 text-center whitespace-nowrap">Deductions</TableHead>
                      <TableHead className="px-2.5 text-center whitespace-nowrap">Net Pay</TableHead>
                      <TableHead className="w-12 px-2 text-center">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.employees.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={9} className="py-10 text-center text-muted-foreground">
                          Belum ada karyawan aktif di site ini.
                        </TableCell>
                      </TableRow>
                    ) : filteredEmployees.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={9} className="py-10 text-center">
                          <div className="flex flex-col items-center gap-2 text-sm text-muted-foreground">
                            <span>Tidak ada karyawan yang cocok dengan pencarian atau filter.</span>
                            <Button type="button" variant="outline" size="sm" onClick={resetEmployeeFilters}>
                              Reset Filter
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredEmployees.map((emp) => {
                        const allowanceTotal = emp.positionAllowance + emp.earningsAmount
                        const deductionTotal = emp.alphaDeduction + emp.totalDeductions
                        return (
                          <TableRow key={emp.id} className="h-14">
                            <TableCell className="w-[185px] max-w-[185px] px-3 py-2 align-middle text-left">
                              <div className="flex items-center justify-between gap-1.5">
                                <span className="line-clamp-2 whitespace-normal font-medium leading-snug">
                                  {emp.name}
                                </span>
                                {(emp.isNewHire || emp.source !== 'auto') && (
                                  <div className="flex shrink-0 items-center gap-1">
                                    {emp.isNewHire && (
                                      <Tooltip>
                                        <TooltipTrigger asChild>
                                          <Badge
                                            variant="outline"
                                            className="cursor-help border-amber-200 bg-amber-50 px-1.5 py-0 text-[10px] leading-4 text-amber-800"
                                          >
                                            NH
                                          </Badge>
                                        </TooltipTrigger>
                                        <TooltipContent>
                                          New Hire Prorate — bergabung di tengah periode berjalan
                                        </TooltipContent>
                                      </Tooltip>
                                    )}
                                    {emp.source !== 'auto' && (
                                      <Tooltip>
                                        <TooltipTrigger asChild>
                                          <Badge
                                            variant="outline"
                                            className={`cursor-help px-1.5 py-0 text-[10px] leading-4 ${sourceBadgeMeta[emp.source].className}`}
                                          >
                                            {sourceBadgeMeta[emp.source].label}
                                          </Badge>
                                        </TooltipTrigger>
                                        <TooltipContent>
                                          {emp.source === 'edited'
                                            ? 'Edited — nilai payroll diubah manual oleh HR'
                                            : 'Excel — nilai payroll diimpor dari Excel'}
                                        </TooltipContent>
                                      </Tooltip>
                                    )}
                                  </div>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="w-[130px] max-w-[130px] px-2.5 py-2 align-middle text-center">
                              <span className="line-clamp-2 whitespace-normal text-sm leading-snug">
                                {emp.position}
                              </span>
                            </TableCell>
                            <TableCell className="px-2.5 py-2 align-middle text-center whitespace-nowrap tabular-nums">
                              <div className="leading-tight">
                                {emp.presentDays}/{emp.effectiveDays}
                              </div>
                              {emp.alphaDays > 0 && (
                                <div className="mt-0.5 text-[11px] leading-tight text-red-600">
                                  {emp.alphaDays} alpha
                                </div>
                              )}
                            </TableCell>
                            <TableCell className="px-2.5 py-2 align-middle text-center whitespace-nowrap tabular-nums">
                              {formatCurrency(emp.baseSalary)}
                            </TableCell>
                            <TableCell className="px-2.5 py-2 align-middle text-center whitespace-nowrap tabular-nums text-emerald-700">
                              {formatCurrency(emp.overtimeEarnings)}
                            </TableCell>
                            <TableCell className="px-2.5 py-2 align-middle text-center whitespace-nowrap tabular-nums text-emerald-700">
                              {formatCurrency(allowanceTotal)}
                            </TableCell>
                            <TableCell className="px-2.5 py-2 align-middle text-center whitespace-nowrap tabular-nums text-red-600">
                              -{formatCurrency(deductionTotal)}
                            </TableCell>
                            <TableCell className="px-2.5 py-2 align-middle text-center whitespace-nowrap font-semibold tabular-nums">
                              {formatCurrency(emp.netPay)}
                            </TableCell>
                            <TableCell className="w-12 px-2 py-2 align-middle text-center">
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8"
                                    aria-label={`Aksi payroll ${emp.name}`}
                                  >
                                    <MoreHorizontal className="h-4 w-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem onClick={() => setViewingEmployee(emp)}>
                                    <Eye className="h-4 w-4" />
                                    View Details
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    disabled={isLocked}
                                    onClick={() => openEditModal(emp)}
                                  >
                                    <Edit className="h-4 w-4" />
                                    Edit Payroll
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </TableCell>
                          </TableRow>
                        )
                      })
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 3: Rules & Adjustments */}
        <TabsContent value="rules-adjustments" className="flex flex-col gap-6">
          <SiteRulesTab
            data={data}
            isLocked={isLocked}
            onToggleSiteRule={handleToggleSiteRule}
          />
          <SiteAdjustmentsTab
            data={data}
            isLocked={isLocked}
            onOpenAddAdjustment={() => {
              setAdjForm({
                userId: '',
                category: 'bonus',
                amount: '',
                reason: '',
              })
              setAdjDialogOpen(true)
            }}
            onDeleteAdjustment={handleDeleteAdjustment}
          />
        </TabsContent>

        {/* Tab 4: Issues & Validation */}
        <TabsContent value="issues">
          <SiteValidationTab
            issues={data.issues}
            isLocked={isLocked}
            onAcknowledge={handleAcknowledgeIssues}
            onGoToEmployees={handleGoToIssueEmployees}
          />
        </TabsContent>

        {/* Tab 5: Audit Log */}
        <TabsContent value="audit">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Audit Log Aktivitas Payroll</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {data.auditLogs.length === 0 ? (
                <div className="px-6 py-8 text-sm text-muted-foreground">
                  Belum ada log aktivitas untuk site ini.
                </div>
              ) : (
                <div className="overflow-x-auto border-t">
                  <Table>
                    <TableHeader className="bg-muted/40">
                      <TableRow>
                        <TableHead>Waktu</TableHead>
                        <TableHead>Nama</TableHead>
                        <TableHead>Action</TableHead>
                        <TableHead>Detail</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.auditLogs.map((log) => (
                        <TableRow key={log.id}>
                          <TableCell className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                            {new Date(log.timestamp).toLocaleString('id-ID')}
                          </TableCell>
                          <TableCell className="text-sm font-medium">{log.actorName}</TableCell>
                          <TableCell>
                            <Badge variant="outline" className="font-mono text-[11px]">
                              {log.action}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-sm">{log.summary}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 6: Finalize & Lock */}
        <TabsContent value="finalize">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Finalize &amp; Lock Payroll</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <div className="grid gap-4 rounded-lg border bg-muted/20 p-4 sm:grid-cols-3">
                <div>
                  <div className="text-xs text-muted-foreground">Total Karyawan</div>
                  <div className="text-xl font-bold tabular-nums">{data.employees.length}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Total Net Pay</div>
                  <div className="text-xl font-bold tabular-nums text-primary">
                    {formatCurrency(summary.netPayroll)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Issues Belum Dikonfirmasi</div>
                  <div className="text-xl font-bold tabular-nums">
                    {unacknowledgedIssues.length}
                  </div>
                </div>
              </div>

              {unacknowledgedIssues.length > 0 && !isLocked && (
                <div className="flex flex-col gap-2 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    <span>
                      Masih ada <strong>{unacknowledgedIssues.length}</strong> issue di tab Issues &amp; Validation yang harus dikonfirmasi HR sebelum periode bisa dikunci.
                    </span>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setActiveTab('issues')}
                  >
                    Buka Validation
                  </Button>
                </div>
              )}

              <div className="flex justify-end">
                {isLocked ? (
                  <Button disabled>
                    <Lock className="mr-2 h-4 w-4" />
                    Sudah Finalized &amp; Locked
                  </Button>
                ) : (
                  <Button
                    disabled={unacknowledgedIssues.length > 0 || data.employees.length === 0}
                    onClick={() => setLockDialogOpen(true)}
                  >
                    <Lock className="mr-2 h-4 w-4" />
                    Finalize &amp; Lock Payroll Periode Ini
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Dialog 1: View Breakdown */}
      <Dialog open={Boolean(viewingEmployee)} onOpenChange={(open) => !open && setViewingEmployee(null)}>
        <DialogContent className="flex max-h-[90vh] flex-col overflow-hidden sm:max-w-2xl">
          <DialogHeader className="shrink-0">
            <DialogTitle>Rincian Payroll — {viewingEmployee?.name}</DialogTitle>
            <DialogDescription>
              {viewingEmployee?.employeeCode ? `${viewingEmployee.employeeCode} · ` : ''}
              {viewingEmployee?.position} · {data.period.monthLabel}
            </DialogDescription>
          </DialogHeader>
          {viewingEmployee && (
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto py-1 pr-1 text-sm">
              <div className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/20 p-3.5">
                <div>
                  <div className="text-xs text-muted-foreground">Base Salary</div>
                  <div className="text-lg font-bold tabular-nums">
                    {formatCurrency(viewingEmployee.baseSalary)}
                  </div>
                  {viewingEmployee.isNewHire && (
                    <div className="text-xs text-amber-700">New Hire Prorate aktif</div>
                  )}
                </div>
                <div className="text-right">
                  <div className="text-xs text-muted-foreground">Net Pay</div>
                  <div className="text-lg font-bold tabular-nums text-emerald-700">
                    {formatCurrency(viewingEmployee.netPay)}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Hadir {viewingEmployee.presentDays}/{viewingEmployee.effectiveDays} hari
                  </div>
                </div>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <div className="flex flex-col gap-2.5 rounded-lg border p-3.5">
                  <p className="border-b pb-2 font-semibold">Rincian Lembur</p>
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-muted-foreground">
                      Fixed OT (12h shift) · {viewingEmployee.overtimeSnapshot?.fixedOtHours ?? viewingEmployee.fixedOtHours} jam
                    </span>
                    <span className="font-medium tabular-nums">
                      {formatCurrency(viewingEmployee.overtimeSnapshot?.fixedOtAmount ?? 0)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-muted-foreground">
                      National Holiday OT · {viewingEmployee.overtimeSnapshot?.holidayOtHours ?? viewingEmployee.holidayOtHours} jam
                    </span>
                    <span className="font-medium tabular-nums">
                      {formatCurrency(viewingEmployee.overtimeSnapshot?.holidayOtAmount ?? 0)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-muted-foreground">
                      OT Replacement (BKO) · {viewingEmployee.overtimeSnapshot?.bkoOtHours ?? viewingEmployee.bkoOtHours} jam
                    </span>
                    <span className="font-medium tabular-nums">
                      {formatCurrency(viewingEmployee.overtimeSnapshot?.bkoOtAmount ?? 0)}
                    </span>
                  </div>
                  {(viewingEmployee.overtimeSnapshot?.adjustmentOvertime ?? 0) > 0 && (
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-muted-foreground">Adjustment Lembur</span>
                      <span className="font-medium tabular-nums">
                        {formatCurrency(viewingEmployee.overtimeSnapshot?.adjustmentOvertime ?? 0)}
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-2.5 rounded-lg border p-3.5">
                  <p className="border-b pb-2 font-semibold">Tunjangan &amp; Potongan</p>
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-muted-foreground">Position Allowance</span>
                    <span className="font-medium text-emerald-700 tabular-nums">
                      +{formatCurrency(viewingEmployee.positionAllowance)}
                    </span>
                  </div>
                  {viewingEmployee.earningsSnapshot.map((item) => (
                    <div key={item.ruleId} className="flex items-center justify-between gap-4">
                      <span className="text-muted-foreground">{item.name}</span>
                      <span className="font-medium text-emerald-700 tabular-nums">
                        +{formatCurrency(item.calculatedAmount)}
                      </span>
                    </div>
                  ))}
                  {viewingEmployee.bonusAmount > 0 && (
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-muted-foreground">Bonus Adjustment</span>
                      <span className="font-medium text-emerald-700 tabular-nums">
                        +{formatCurrency(viewingEmployee.bonusAmount)}
                      </span>
                    </div>
                  )}
                  {(viewingEmployee.deductionsSnapshot?.items ?? []).map((item) => (
                    <div key={item.ruleId} className="flex items-center justify-between gap-4">
                      <span className="text-muted-foreground">{item.name}</span>
                      <span className="font-medium text-red-600 tabular-nums">
                        -{formatCurrency(item.calculatedAmount)}
                      </span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-muted-foreground">
                      Penalty Alpha ({viewingEmployee.alphaDays} / {viewingEmployee.effectiveDays} hari)
                    </span>
                    <span
                      className={
                        viewingEmployee.alphaDeduction > 0
                          ? 'font-medium text-red-600 tabular-nums'
                          : 'tabular-nums text-muted-foreground'
                      }
                    >
                      -{formatCurrency(viewingEmployee.alphaDeduction)}
                    </span>
                  </div>
                </div>
              </div>

              {viewingEmployee.hrActionNote && (
                <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                  {viewingEmployee.hrActionNote}
                </p>
              )}
            </div>
          )}
          <DialogFooter className="shrink-0 border-t pt-3">
            <Button variant="outline" onClick={() => setViewingEmployee(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog 2: Edit Payroll (with Live Preview + Reset to Auto) */}
      <Dialog open={Boolean(editingEmployee)} onOpenChange={(open) => !open && setEditingEmployee(null)}>
        <DialogContent className="flex max-h-[90vh] flex-col overflow-hidden sm:max-w-3xl lg:max-w-4xl">
          <DialogHeader className="shrink-0">
            <DialogTitle>Edit Payroll — {editingEmployee?.name}</DialogTitle>
            <DialogDescription>
              {editingEmployee?.position} · {data.period.monthLabel}
            </DialogDescription>
          </DialogHeader>
          {editingEmployee && (
            <div className="min-h-0 flex-1 overflow-y-auto py-1 pr-1">
              <div className="grid gap-5 md:grid-cols-12">
                <div className="flex flex-col gap-4 md:col-span-7">
                  <div className="rounded-lg border bg-muted/20 p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                        Kehadiran
                      </span>
                      <span className="text-xs text-muted-foreground">
                        Hari efektif kerja
                      </span>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="edit-effective" className="text-xs">Hari Efektif</Label>
                        <Input
                          id="edit-effective"
                          type="number"
                          min={0}
                          max={31}
                          value={editForm.effectiveDays}
                          onChange={(e) => setEditForm((f) => ({ ...f, effectiveDays: e.target.value }))}
                          className="bg-background tabular-nums"
                        />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="edit-present" className="text-xs">Hari Hadir</Label>
                        <Input
                          id="edit-present"
                          type="number"
                          min={0}
                          max={31}
                          value={editForm.presentDays}
                          onChange={(e) => setEditForm((f) => ({ ...f, presentDays: e.target.value }))}
                          className="bg-background tabular-nums"
                        />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="edit-alpha" className="text-xs">Hari Alpha</Label>
                        <Input
                          id="edit-alpha"
                          type="number"
                          min={0}
                          max={31}
                          value={editForm.alphaDays}
                          onChange={(e) => setEditForm((f) => ({ ...f, alphaDays: e.target.value }))}
                          className="bg-background tabular-nums"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="rounded-lg border bg-muted/20 p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                        Komponen Gaji
                      </span>
                      <span className="text-xs text-muted-foreground">Nominal Rp</span>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="edit-base" className="text-xs">Base Salary</Label>
                        <Input
                          id="edit-base"
                          type="number"
                          min={0}
                          value={editForm.baseSalary}
                          onChange={(e) => setEditForm((f) => ({ ...f, baseSalary: e.target.value }))}
                          className="bg-background tabular-nums"
                        />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="edit-ot" className="text-xs">Overtime Earnings</Label>
                        <Input
                          id="edit-ot"
                          type="number"
                          min={0}
                          value={editForm.overtimeEarnings}
                          onChange={(e) => setEditForm((f) => ({ ...f, overtimeEarnings: e.target.value }))}
                          className="bg-background tabular-nums"
                        />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="edit-pos-allowance" className="text-xs">Position Allowance</Label>
                        <Input
                          id="edit-pos-allowance"
                          type="number"
                          min={0}
                          value={editForm.positionAllowance}
                          onChange={(e) => setEditForm((f) => ({ ...f, positionAllowance: e.target.value }))}
                          className="bg-background tabular-nums"
                        />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="edit-earnings" className="text-xs">Site Earnings</Label>
                        <Input
                          id="edit-earnings"
                          type="number"
                          min={0}
                          value={editForm.earningsAmount}
                          onChange={(e) => setEditForm((f) => ({ ...f, earningsAmount: e.target.value }))}
                          className="bg-background tabular-nums"
                        />
                      </div>
                      <div className="flex flex-col gap-1.5 sm:col-span-2">
                        <Label htmlFor="edit-deductions" className="text-xs">Potongan Tetap (di luar Alpha)</Label>
                        <Input
                          id="edit-deductions"
                          type="number"
                          min={0}
                          value={editForm.totalDeductions}
                          onChange={(e) => setEditForm((f) => ({ ...f, totalDeductions: e.target.value }))}
                          className="bg-background tabular-nums"
                        />
                      </div>
                      <div className="flex flex-col gap-1.5 sm:col-span-2">
                        <Label htmlFor="edit-note" className="text-xs">Catatan HR (opsional)</Label>
                        <Input
                          id="edit-note"
                          value={editForm.note}
                          placeholder="Contoh: Koreksi absen lapangan disetujui manajer"
                          onChange={(e) => setEditForm((f) => ({ ...f, note: e.target.value }))}
                          className="bg-background"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {editPreview && (
                  <div className="flex flex-col justify-between rounded-lg border bg-muted/30 p-4 md:col-span-5">
                    <div className="flex flex-col gap-3">
                      <div className="flex items-center justify-between border-b pb-2.5">
                        <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                          Ringkasan Gaji
                        </span>
                        {(() => {
                          const diff = editPreview.netPay - editingEmployee.netPay
                          if (diff === 0) {
                            return (
                              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                                Nilai saat ini
                              </span>
                            )
                          }
                          if (diff > 0) {
                            return (
                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 tabular-nums">
                                +{formatCurrency(diff)}
                              </span>
                            )
                          }
                          return (
                            <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700 tabular-nums">
                              -{formatCurrency(Math.abs(diff))}
                            </span>
                          )
                        })()}
                      </div>

                      <div className="flex flex-col gap-2.5 text-sm">
                        <div className="flex items-center justify-between">
                          <span className="text-muted-foreground">Base Salary</span>
                          <span className="font-medium tabular-nums">
                            {formatCurrency(editPreview.baseSalary)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-muted-foreground">Overtime</span>
                          <span className="font-medium text-emerald-700 tabular-nums">
                            {formatCurrency(editPreview.overtimeEarnings)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-muted-foreground">Allowance</span>
                          <span className="font-medium text-emerald-700 tabular-nums">
                            {formatCurrency(editPreview.allowance)}
                          </span>
                        </div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-muted-foreground">Deductions</p>
                            <p className="text-[11px] text-muted-foreground">
                              {editPreview.alphaDays > 0
                                ? `Tetap + Alpha (${editPreview.alphaDays}h)`
                                : 'Potongan tetap'}
                            </p>
                          </div>
                          <span className="shrink-0 font-medium text-red-600 tabular-nums">
                            -{formatCurrency(editPreview.deductions)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 border-t pt-3">
                      <div className="flex items-baseline justify-between">
                        <span className="text-sm font-semibold">Net Pay</span>
                        <span className="text-xl font-bold text-emerald-700 tabular-nums">
                          {formatCurrency(editPreview.netPay)}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
          <DialogFooter className="shrink-0 flex-col gap-2 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
            {editingEmployee && editingEmployee.source !== 'auto' ? (
              <Button
                variant="ghost"
                type="button"
                disabled={resettingEdit || savingEdit}
                onClick={() => handleResetToAuto(editingEmployee)}
              >
                <RotateCcw className="mr-1.5 h-4 w-4" />
                {resettingEdit ? 'Mereset...' : 'Reset ke Data Absensi'}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setEditingEmployee(null)}>
                Cancel
              </Button>
              <Button disabled={savingEdit || resettingEdit} onClick={handleSaveEdit}>
                {savingEdit ? 'Menyimpan...' : 'Save Changes'}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog 3: Import Excel with Conflict Resolution */}
      <Dialog open={importDialogOpen} onOpenChange={setImportDialogOpen}>
        <DialogContent className="flex max-h-[90vh] flex-col overflow-hidden sm:max-w-3xl lg:max-w-4xl">
          <DialogHeader className="shrink-0">
            <DialogTitle className="flex items-center gap-2">
              <FileSpreadsheet className="h-5 w-5 text-emerald-700" />
              Import Rekap Excel (Preview &amp; Konflik)
            </DialogTitle>
            <DialogDescription>
              Upload file rekap (.xlsx, .xls, atau .csv) dari Download Template. Sistem akan mendeteksi karyawan yang sebelumnya sudah diedit manual oleh HR.
            </DialogDescription>
          </DialogHeader>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="payroll-excel-file">File Excel / CSV Rekap</Label>
              <Input
                id="payroll-excel-file"
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={(e) => void handleFileChange(e.target.files?.[0])}
              />
              {importFileName && (
                <p className="text-xs text-muted-foreground">
                  File terbaca: <strong>{importFileName}</strong> ({parsedRows.length} baris ditemukan).
                </p>
              )}
            </div>

            {editedConflictCount > 0 && (
              <div className="flex flex-col gap-2 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-sm">
                <p className="font-semibold text-amber-900">
                  Terdeteksi {editedConflictCount} karyawan yang sudah pernah di-edit manual:
                </p>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Button
                    type="button"
                    size="sm"
                    variant={excelStrategy === 'keep_edited' ? 'default' : 'outline'}
                    onClick={() => setExcelStrategy('keep_edited')}
                  >
                    Pertahankan Edit Manual (Aman)
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={excelStrategy === 'overwrite_all' ? 'default' : 'outline'}
                    onClick={() => setExcelStrategy('overwrite_all')}
                  >
                    Timpa Semua dengan Excel
                  </Button>
                </div>
              </div>
            )}

            {importPreviewMatches.length > 0 && (
              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader className="bg-muted/40">
                    <TableRow>
                      <TableHead>Employee</TableHead>
                      <TableHead>Status Saat Ini</TableHead>
                      <TableHead>Data Saat Ini</TableHead>
                      <TableHead>Data Baru di Excel</TableHead>
                      <TableHead>Hasil Terapkan</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {importPreviewMatches.map(({ idx, row, matched }) => {
                      const willSkip = matched?.source === 'edited' && excelStrategy === 'keep_edited'
                      return (
                        <TableRow key={idx}>
                          <TableCell className="font-medium">
                            {matched?.name ?? row.name ?? row.employeeCode ?? '-'}
                          </TableCell>
                          <TableCell>
                            {matched ? (
                              <Badge variant="outline" className={sourceBadgeMeta[matched.source].className}>
                                {sourceBadgeMeta[matched.source].label}
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="border-red-200 bg-red-50 text-red-700">
                                Tidak Cocok
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {matched
                              ? `${matched.presentDays}h hadir, ${matched.alphaDays} alpha, ${formatCurrency(matched.overtimeEarnings)} OT`
                              : '-'}
                          </TableCell>
                          <TableCell className="text-xs font-medium">
                            {`${row.presentDays ?? matched?.presentDays ?? 0}h hadir, ${row.alphaDays ?? matched?.alphaDays ?? 0} alpha, ${formatCurrency(row.overtimeEarnings ?? matched?.overtimeEarnings ?? 0)} OT`}
                          </TableCell>
                          <TableCell className="text-xs">
                            {!matched ? (
                              <span className="text-red-600">Dilewati</span>
                            ) : willSkip ? (
                              <span className="font-medium text-amber-700">Dipertahankan (Edited)</span>
                            ) : (
                              <span className="font-medium text-emerald-700">Pakai Excel</span>
                            )}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
          <DialogFooter className="shrink-0 border-t pt-3">
            <Button variant="outline" onClick={() => setImportDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={importing || parsedRows.length === 0}
              onClick={handleImportSubmit}
            >
              {importing ? 'Memproses...' : 'Terapkan Import Excel'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog 4: Set Cut-Off */}
      <Dialog open={cutoffDialogOpen} onOpenChange={setCutoffDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Set Cut-Off — {data.site.name}</DialogTitle>
            <DialogDescription className="sr-only">
              Pilih tanggal tutup cut-off bulanan untuk periode {data.period.monthLabel}.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3.5 py-2">
            <div className="flex items-center justify-between gap-3">
              <Label>Tanggal Cut-Off</Label>
              <div className="flex items-center gap-2">
                <Switch
                  id="follow-prev-cutoff"
                  checked={draftFollowPrev}
                  onCheckedChange={(checked) => {
                    setDraftFollowPrev(checked)
                    if (checked) {
                      setDraftCutoff(data.period.prevCutoffDay)
                    }
                  }}
                />
                <Label
                  htmlFor="follow-prev-cutoff"
                  className="cursor-pointer text-xs font-normal text-muted-foreground"
                >
                  Sama dengan bulan sebelumnya
                </Label>
              </div>
            </div>
            <div
              role="group"
              aria-label="Pilih tanggal cut-off bulanan"
              className="grid grid-cols-7 gap-1.5 rounded-lg border bg-muted/15 p-2.5"
            >
              {CUTOFF_NUMERIC_DAYS.map((day) => {
                const selected = draftCutoff === day
                return (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setDraftCutoff(day)
                      setDraftFollowPrev(false)
                    }}
                    className={cn(
                      'flex h-10 items-center justify-center rounded-md border text-sm font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      selected
                        ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                        : 'border-border bg-background text-foreground hover:bg-muted',
                    )}
                  >
                    {day}
                  </button>
                )
              })}
              <button
                type="button"
                aria-pressed={draftCutoff === 'end_of_month'}
                onClick={() => {
                  setDraftCutoff('end_of_month')
                  setDraftFollowPrev(false)
                }}
                className={cn(
                  'flex h-10 flex-col items-center justify-center rounded-md border px-1 text-center text-[10px] font-semibold leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  draftCutoff === 'end_of_month'
                    ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                    : 'border-border bg-background text-foreground hover:bg-muted',
                )}
              >
                <span>End</span>
                <span>Date</span>
              </button>
            </div>
            {(() => {
              const preview = previewCutoffWindow(
                draftCutoff,
                data.period.monthKey,
                data.period.prevEndDateIso,
              )
              return (
                <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/20 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">
                      Rentang {data.period.monthLabel} ({formatCutoffLabel(draftCutoff)}):
                    </span>
                    <span className="font-semibold tabular-nums">{preview.rangeLabel}</span>
                  </div>
                  {preview.isStitchedTransition ? (
                    <p className="text-[11px] leading-snug text-amber-700 dark:text-amber-400">
                      Menyambung otomatis dari akhir periode sebelumnya ({preview.totalDays} hari) tanpa hari terlewat atau ganda. Warning akan muncul di Issues &amp; Validation untuk dicek ulang HR.
                    </p>
                  ) : (
                    <p className="text-[11px] leading-snug text-muted-foreground">
                      Default End Date: 1 - akhir bulan. Cut-off 29 mengikuti tanggal terakhir Februari (28 atau 29 saat kabisat).
                    </p>
                  )}
                </div>
              )
            })()}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCutoffDialogOpen(false)}>
              Cancel
            </Button>
            <Button disabled={savingCutoff} onClick={handleSaveCutoff}>
              {savingCutoff ? 'Menyimpan...' : 'Save Cut-Off'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog 5: Add Individual Adjustment */}
      <AddAdjustmentDialog
        open={adjDialogOpen}
        onOpenChange={setAdjDialogOpen}
        employees={data.employees}
        form={adjForm}
        onFormChange={setAdjForm}
        saving={savingAdj}
        onSubmit={handleCreateAdjustment}
      />

      {/* Dialog 6: Finalize & Lock Confirmation */}
      <Dialog open={lockDialogOpen} onOpenChange={setLockDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Finalize &amp; Lock Payroll?</DialogTitle>
            <DialogDescription>
              Setelah dikunci untuk periode {data.period.monthLabel}, seluruh data payroll di {data.site.name} tidak dapat diubah lagi dan langsung diterbitkan ke Payroll Slip.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLockDialogOpen(false)}>
              Cancel
            </Button>
            <Button disabled={locking} onClick={handleFinalizeAndLock}>
              <Lock className="mr-1.5 h-4 w-4" />
              {locking ? 'Mengunci...' : 'Ya, Finalize & Lock'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
