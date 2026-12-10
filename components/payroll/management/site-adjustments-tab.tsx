'use client'

import { useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { Plus, Trash2 } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import type { SiteDetailResponse } from './site-detail-api-types'

interface SiteAdjustmentsTabProps {
  data: SiteDetailResponse
  isLocked: boolean
  onToggleSiteRule: (params: {
    kind: 'earning' | 'deduction'
    ruleId: string
    enabled: boolean
    positionId?: string | null
  }) => Promise<void>
  onOpenAddAdjustment: () => void
  onDeleteAdjustment: (id: string) => Promise<void>
}

const earningTypeLabel: Record<string, string> = {
  fixed_monthly: 'Fixed / Bulan',
  per_attendance_day: 'Per Hari Hadir',
  per_shift: 'Per Shift',
}

export function SiteAdjustmentsTab({
  data,
  isLocked,
  onToggleSiteRule,
  onOpenAddAdjustment,
  onDeleteAdjustment,
}: SiteAdjustmentsTabProps) {
  const [busyKey, setBusyKey] = useState<string | null>(null)

  const earningAssignMap = new Map(
    data.siteRules.earningAssignments.map((a) => [a.earningRuleId, a]),
  )
  const deductionAssignSet = new Set(
    data.siteRules.deductionAssignments.map((a) => a.deductionRuleId),
  )

  const handleToggle = async (params: {
    kind: 'earning' | 'deduction'
    ruleId: string
    enabled: boolean
    positionId?: string | null
  }) => {
    const key = `${params.kind}-${params.ruleId}`
    setBusyKey(key)
    try {
      await onToggleSiteRule(params)
    } finally {
      setBusyKey(null)
    }
  }

  return (
    <div className="space-y-6">
      {/* Bagian 1: Apply Site Earnings & Deductions */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Site Earnings (Tunjangan Site)</CardTitle>
            <CardDescription>
              Aktifkan rule dari Manage Salary untuk otomatis dihitung ke seluruh karyawan atau jabatan tertentu di site ini.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {data.siteRules.masterEarnings.length === 0 ? (
              <div className="px-6 py-6 text-sm text-muted-foreground">
                Belum ada Master Earning aktif di Manage Salary.
              </div>
            ) : (
              <div className="divide-y border-t">
                {data.siteRules.masterEarnings.map((rule) => {
                  const assigned = earningAssignMap.get(rule.id)
                  const isEnabled = Boolean(assigned)
                  const isBusy = busyKey === `earning-${rule.id}`

                  return (
                    <div
                      key={rule.id}
                      className="flex flex-col gap-2 px-6 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium">{rule.name}</span>
                          <span className="text-xs text-muted-foreground">
                            · {earningTypeLabel[rule.calculationType] ?? rule.calculationType}
                          </span>
                        </div>
                        <div className="text-xs tabular-nums text-emerald-700 dark:text-emerald-400">
                          + {formatCurrency(rule.amount)}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {isEnabled && (
                          <Select
                            value={assigned?.positionId ?? 'ALL'}
                            disabled={isLocked || isBusy}
                            onValueChange={(val) =>
                              handleToggle({
                                kind: 'earning',
                                ruleId: rule.id,
                                enabled: true,
                                positionId: val === 'ALL' ? null : val,
                              })
                            }
                          >
                            <SelectTrigger className="h-8 w-[150px] text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="ALL">Semua Jabatan</SelectItem>
                              {data.positions.map((pos) => (
                                <SelectItem key={pos.id} value={pos.id}>
                                  {pos.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                        <Switch
                          checked={isEnabled}
                          disabled={isLocked || isBusy}
                          aria-label={`Apply ${rule.name} ke site`}
                          onCheckedChange={(checked) =>
                            handleToggle({
                              kind: 'earning',
                              ruleId: rule.id,
                              enabled: checked,
                              positionId: assigned?.positionId ?? null,
                            })
                          }
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Site Deductions (BPJS & Potongan)</CardTitle>
            <CardDescription>
              Aktifkan rule dari Manage Deduction untuk site ini. Tipe persentase dihitung dari Base Salary saja.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {data.siteRules.masterDeductions.length === 0 ? (
              <div className="px-6 py-6 text-sm text-muted-foreground">
                Belum ada Master Deduction aktif di Manage Deduction.
              </div>
            ) : (
              <div className="divide-y border-t">
                {data.siteRules.masterDeductions.map((rule) => {
                  const isEnabled = deductionAssignSet.has(rule.id)
                  const isBusy = busyKey === `deduction-${rule.id}`

                  return (
                    <div
                      key={rule.id}
                      className="flex items-center justify-between gap-4 px-6 py-3"
                    >
                      <div className="space-y-0.5">
                        <div className="text-sm font-medium">{rule.name}</div>
                        <div className="text-xs tabular-nums text-red-600 dark:text-red-400">
                          {rule.deductionType === 'percentage'
                            ? `- ${rule.value}% × Base Salary`
                            : `- ${formatCurrency(rule.value)} / bulan`}
                        </div>
                      </div>
                      <Switch
                        checked={isEnabled}
                        disabled={isLocked || isBusy}
                        aria-label={`Apply ${rule.name} ke site`}
                        onCheckedChange={(checked) =>
                          handleToggle({
                            kind: 'deduction',
                            ruleId: rule.id,
                            enabled: checked,
                          })
                        }
                      />
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Bagian 2: Individual / Personel Adjustments */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <div>
            <CardTitle className="text-base">Individual Adjustments (Personel Satuan)</CardTitle>
            <CardDescription>
              Tambahkan bonus, lembur tambahan, atau potongan khusus (mis. kasbon) untuk karyawan tertentu di periode ini.
            </CardDescription>
          </div>
          <Button size="sm" disabled={isLocked} onClick={onOpenAddAdjustment}>
            <Plus className="mr-1.5 h-4 w-4" />
            Add Adjustment
          </Button>
        </CardHeader>
        <CardContent>
          {data.adjustments.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Belum ada adjustment personel satuan untuk periode {data.period.monthLabel}.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader className="bg-muted/40">
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Created</TableHead>
                    <TableHead className="text-center">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.adjustments.map((adj) => (
                    <TableRow key={adj.id}>
                      <TableCell className="font-medium">{adj.employeeName}</TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={
                            adj.category === 'overtime'
                              ? 'border-blue-200 bg-blue-50 text-blue-700'
                              : adj.category === 'bonus'
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                : 'border-red-200 bg-red-50 text-red-700'
                          }
                        >
                          {adj.category === 'overtime'
                            ? 'Overtime'
                            : adj.category === 'bonus'
                              ? 'Bonus'
                              : 'Deduction'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-sm">{adj.reason}</TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {adj.category === 'deduction' ? '-' : '+'}
                        {formatCurrency(adj.amount)}
                      </TableCell>
                      <TableCell className="text-xs tabular-nums text-muted-foreground">
                        {new Date(adj.createdAt).toLocaleDateString('id-ID')}
                      </TableCell>
                      <TableCell className="text-center">
                        <Button
                          variant="ghost"
                          size="icon"
                          disabled={isLocked}
                          aria-label={`Hapus adjustment ${adj.employeeName}`}
                          onClick={() => onDeleteAdjustment(adj.id)}
                        >
                          <Trash2 className="h-4 w-4 text-red-600" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
