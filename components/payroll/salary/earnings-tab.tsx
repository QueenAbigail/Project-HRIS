'use client'

import { useMemo, useState } from 'react'
import useSWR from 'swr'
import { Skeleton } from '@/components/ui/skeleton'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { earningCalculationGroups } from '@/lib/payroll-earnings'
import { EarningDialog } from './earning-dialog'
import { EarningRuleGroup } from './earning-rule-group'
import type {
  EarningCalculationType,
  MasterEarningFormValues,
  MasterEarningRule,
  MasterEarningsResponse,
} from './types'

const ENDPOINT = '/api/payroll/earnings'

async function fetcher(url: string): Promise<MasterEarningsResponse> {
  const res = await fetch(url)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error ?? 'Failed to load payroll earning rules')
  return body
}

function toPayload(values: MasterEarningFormValues) {
  return {
    name: values.name,
    calculationType: values.calculationType,
    amount: Number(values.amount),
    isTaxable: values.isTaxable,
    status: values.status,
  }
}

export function EarningsTab({
  initialData,
  externalCreateOpen = false,
  onExternalCreateOpenChange,
}: {
  initialData?: MasterEarningsResponse
  externalCreateOpen?: boolean
  onExternalCreateOpenChange?: (open: boolean) => void
}) {
  const { data, error, isLoading, mutate } = useSWR(ENDPOINT, fetcher, {
    fallbackData: initialData,
    revalidateOnFocus: false,
    dedupingInterval: 30_000,
    revalidateOnMount: !initialData,
  })
  const [dialogOpen, setDialogOpen] = useState(false)
  const [defaultCalculationType, setDefaultCalculationType] =
    useState<EarningCalculationType>('fixed_monthly')
  const [editingRule, setEditingRule] = useState<MasterEarningRule | null>(null)
  const [deactivateTarget, setDeactivateTarget] = useState<MasterEarningRule | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const openCreate = (calculationType: EarningCalculationType = 'fixed_monthly') => {
    setEditingRule(null)
    setDefaultCalculationType(calculationType)
    setDialogOpen(true)
  }

  const openEdit = (rule: MasterEarningRule) => {
    onExternalCreateOpenChange?.(false)
    setEditingRule(rule)
    setDefaultCalculationType(rule.calculationType)
    setDialogOpen(true)
  }

  const handleDialogOpenChange = (open: boolean) => {
    setDialogOpen(open)
    if (!open) {
      setEditingRule(null)
      onExternalCreateOpenChange?.(false)
    }
  }

  const handleSubmit = async (values: MasterEarningFormValues) => {
    const activeRule = externalCreateOpen ? null : editingRule
    const res = await fetch(activeRule ? `${ENDPOINT}/${activeRule.id}` : ENDPOINT, {
      method: activeRule ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(toPayload(values)),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) return (body.error as string) ?? 'Failed to save earning rule'

    await mutate()
    handleDialogOpenChange(false)
    return null
  }

  const handleDeactivate = async () => {
    if (!deactivateTarget) return
    setActionError(null)
    const res = await fetch(`${ENDPOINT}/${deactivateTarget.id}`, { method: 'DELETE' })
    if (!res.ok) {
      const body = await res.json().catch(() => ({}))
      setActionError(body.error ?? 'Failed to deactivate earning rule')
    } else {
      await mutate()
    }
    setDeactivateTarget(null)
  }

  const allRules = useMemo(() => data?.rules ?? [], [data])

  const groupsWithRules = useMemo(
    () =>
      earningCalculationGroups
        .map((group) => ({
          group,
          rules: allRules.filter((rule) => rule.calculationType === group.id),
        }))
        .filter(({ rules }) => rules.length > 0),
    [allRules],
  )

  const effectiveDialogOpen = dialogOpen || externalCreateOpen
  const effectiveEditingRule = externalCreateOpen ? null : editingRule
  const effectiveDefaultCalculationType = externalCreateOpen
    ? 'fixed_monthly'
    : defaultCalculationType

  return (
    <div className="space-y-6">
      {actionError && (
        <p role="alert" className="text-sm text-destructive">
          {actionError}
        </p>
      )}

      {isLoading && (
        <div className="space-y-4">
          <Skeleton className="h-44 w-full" />
          <Skeleton className="h-44 w-full" />
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-destructive/40 p-6 text-sm text-destructive">
          {error.message}
        </div>
      )}

      {data && allRules.length === 0 && (
        <div className="rounded-lg border border-dashed p-10 text-center">
          <p className="font-medium">No earning rules yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Add your first earning rule here, then assign it to sites in Payroll Management.
          </p>
        </div>
      )}

      <div className="space-y-6">
        {groupsWithRules.map(({ group, rules }) => (
          <EarningRuleGroup
            key={group.id}
            group={group}
            rules={rules}
            onAdd={openCreate}
            onEdit={openEdit}
            onDeactivate={setDeactivateTarget}
          />
        ))}
      </div>

      <EarningDialog
        open={effectiveDialogOpen}
        rule={effectiveEditingRule}
        defaultCalculationType={effectiveDefaultCalculationType}
        onOpenChange={handleDialogOpenChange}
        onSubmit={handleSubmit}
      />

      <AlertDialog
        open={Boolean(deactivateTarget)}
        onOpenChange={(open) => !open && setDeactivateTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Deactivate earning rule?</AlertDialogTitle>
            <AlertDialogDescription>
              Deactivating {deactivateTarget?.name} will mark this earning rule as inactive while
              preserving historical payroll records.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep Active</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeactivate}>Deactivate</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
