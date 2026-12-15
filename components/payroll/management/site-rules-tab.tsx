'use client'

import { useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { formatCurrency } from '@/lib/utils'
import type { SiteDetailResponse } from './site-detail-api-types'

interface SiteRulesTabProps {
  data: SiteDetailResponse
  isLocked: boolean
  onToggleSiteRule: (params: {
    kind: 'earning' | 'deduction'
    ruleId: string
    enabled: boolean
    positionId?: string | null
  }) => Promise<void>
}

const earningTypeLabel: Record<string, string> = {
  fixed_monthly: 'Fixed / Bulan',
  per_attendance_day: 'Per Hari Hadir',
  per_shift: 'Per Shift',
}

export function SiteRulesTab({
  data,
  isLocked,
  onToggleSiteRule,
}: SiteRulesTabProps) {
  const [busyKeys, setBusyKeys] = useState<Record<string, boolean>>({})
  const queueRef = useRef<Promise<void>>(Promise.resolve())

  const earningAssignMap = new Map(
    data.siteRules.earningAssignments.map((a) => [a.earningRuleId, a]),
  )
  const deductionAssignSet = new Set(
    data.siteRules.deductionAssignments.map((a) => a.deductionRuleId),
  )

  const handleToggle = (params: {
    kind: 'earning' | 'deduction'
    ruleId: string
    enabled: boolean
    positionId?: string | null
  }) => {
    const key = `${params.kind}-${params.ruleId}`
    setBusyKeys((prev) => ({ ...prev, [key]: true }))

    // Queue rule toggles sequentially so concurrent clicks never contend on the site DB row lock
    const run = queueRef.current.then(async () => {
      try {
        await onToggleSiteRule(params)
      } finally {
        setBusyKeys((prev) => {
          const next = { ...prev }
          delete next[key]
          return next
        })
      }
    })
    queueRef.current = run.catch(() => {})
    return run
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Site Earnings (Tunjangan Site)</CardTitle>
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
                const isBusy = Boolean(busyKeys[`earning-${rule.id}`])

                return (
                  <div
                    key={rule.id}
                    className="flex flex-col gap-2 px-6 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex flex-col gap-0.5">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium">{rule.name}</span>
                        <span className="text-xs text-muted-foreground">
                          · {earningTypeLabel[rule.calculationType] ?? rule.calculationType}
                        </span>
                      </div>
                      <div className="text-xs tabular-nums text-emerald-700">
                        + {formatCurrency(rule.amount)}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {isBusy && (
                        <Loader2
                          className="h-4 w-4 animate-spin text-muted-foreground"
                          aria-label={`Menyimpan ${rule.name}`}
                        />
                      )}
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
          <CardTitle className="text-base">Site Deductions (BPJS &amp; Potongan)</CardTitle>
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
                const isBusy = Boolean(busyKeys[`deduction-${rule.id}`])

                return (
                  <div
                    key={rule.id}
                    className="flex items-center justify-between gap-4 px-6 py-3"
                  >
                    <div className="flex flex-col gap-0.5">
                      <div className="text-sm font-medium">{rule.name}</div>
                      <div className="text-xs tabular-nums text-red-600">
                        {rule.deductionType === 'percentage'
                          ? `- ${rule.value}% × Base Salary`
                          : `- ${formatCurrency(rule.value)} / bulan`}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {isBusy && (
                        <Loader2
                          className="h-4 w-4 animate-spin text-muted-foreground"
                          aria-label={`Menyimpan ${rule.name}`}
                        />
                      )}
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
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
