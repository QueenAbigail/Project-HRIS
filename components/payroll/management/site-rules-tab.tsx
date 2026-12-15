'use client'

import { useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { formatCurrency } from '@/lib/utils'
import { PositionMultiSelect } from './position-multi-select'
import type { SiteDetailResponse } from './site-detail-api-types'

interface SiteRulesTabProps {
  data: SiteDetailResponse
  isLocked: boolean
  onToggleSiteRule: (params: {
    kind: 'earning' | 'deduction'
    ruleId: string
    enabled: boolean
    positionIds?: string[] | null
  }) => Promise<void>
}

const earningTypeLabel: Record<string, string> = {
  fixed_monthly: 'Fixed / Bulan',
  per_attendance_day: 'Per Hari Hadir',
  per_shift: 'Per Shift',
}

function resolveAssignedPositions(
  rows: Array<{ positionId: string | null }>,
): { isEnabled: boolean; positionIds: string[] | null } {
  if (rows.length === 0) {
    return { isEnabled: false, positionIds: null }
  }
  if (rows.some((r) => r.positionId === null)) {
    return { isEnabled: true, positionIds: null }
  }
  const ids = Array.from(
    new Set(rows.map((r) => r.positionId).filter((id): id is string => Boolean(id))),
  )
  return {
    isEnabled: ids.length > 0,
    positionIds: ids.length > 0 ? ids : null,
  }
}

export function SiteRulesTab({
  data,
  isLocked,
  onToggleSiteRule,
}: SiteRulesTabProps) {
  const [busyKeys, setBusyKeys] = useState<Record<string, boolean>>({})
  const queueRef = useRef<Promise<void>>(Promise.resolve())

  const earningByRule = new Map<string, Array<{ positionId: string | null }>>()
  for (const a of data.siteRules.earningAssignments) {
    const list = earningByRule.get(a.earningRuleId) ?? []
    list.push({ positionId: a.positionId })
    earningByRule.set(a.earningRuleId, list)
  }

  const deductionByRule = new Map<string, Array<{ positionId: string | null }>>()
  for (const a of data.siteRules.deductionAssignments) {
    const list = deductionByRule.get(a.deductionRuleId) ?? []
    list.push({ positionId: a.positionId })
    deductionByRule.set(a.deductionRuleId, list)
  }

  const handleToggle = (params: {
    kind: 'earning' | 'deduction'
    ruleId: string
    enabled: boolean
    positionIds?: string[] | null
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
                const { isEnabled, positionIds } = resolveAssignedPositions(
                  earningByRule.get(rule.id) ?? [],
                )
                const isBusy = Boolean(busyKeys[`earning-${rule.id}`])

                return (
                  <div
                    key={rule.id}
                    className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span className="text-sm font-medium">{rule.name}</span>
                        <span className="text-xs text-muted-foreground">
                          · {earningTypeLabel[rule.calculationType] ?? rule.calculationType}
                        </span>
                      </div>
                      <div className="text-xs tabular-nums text-emerald-700">
                        + {formatCurrency(rule.amount)}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center justify-end gap-2">
                      {isBusy && (
                        <Loader2
                          className="size-4 animate-spin text-muted-foreground"
                          aria-label={`Menyimpan ${rule.name}`}
                        />
                      )}
                      {isEnabled && (
                        <PositionMultiSelect
                          positions={data.positions}
                          value={positionIds}
                          disabled={isLocked || isBusy}
                          ariaLabel={`Pilih jabatan untuk ${rule.name}`}
                          onApply={(nextIds) =>
                            handleToggle({
                              kind: 'earning',
                              ruleId: rule.id,
                              enabled: true,
                              positionIds: nextIds,
                            })
                          }
                        />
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
                            positionIds: checked ? null : undefined,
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
                const { isEnabled, positionIds } = resolveAssignedPositions(
                  deductionByRule.get(rule.id) ?? [],
                )
                const isBusy = Boolean(busyKeys[`deduction-${rule.id}`])

                return (
                  <div
                    key={rule.id}
                    className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <div className="text-sm font-medium">{rule.name}</div>
                      <div className="text-xs tabular-nums text-red-600">
                        {rule.deductionType === 'percentage'
                          ? `- ${rule.value}% × Base Salary`
                          : `- ${formatCurrency(rule.value)} / bulan`}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center justify-end gap-2">
                      {isBusy && (
                        <Loader2
                          className="size-4 animate-spin text-muted-foreground"
                          aria-label={`Menyimpan ${rule.name}`}
                        />
                      )}
                      {isEnabled && (
                        <PositionMultiSelect
                          positions={data.positions}
                          value={positionIds}
                          disabled={isLocked || isBusy}
                          ariaLabel={`Pilih jabatan untuk ${rule.name}`}
                          onApply={(nextIds) =>
                            handleToggle({
                              kind: 'deduction',
                              ruleId: rule.id,
                              enabled: true,
                              positionIds: nextIds,
                            })
                          }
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
                            positionIds: checked ? null : undefined,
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
