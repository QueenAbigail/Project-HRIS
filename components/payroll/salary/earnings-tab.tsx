'use client'

import { useMemo, useState } from 'react'
import useSWR from 'swr'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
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

export function EarningsTab() {
  const { data, error, isLoading, mutate } = useSWR(ENDPOINT, fetcher)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [defaultCalculationType, setDefaultCalculationType] =
    useState<EarningCalculationType>('fixed_monthly')
  const [editingRule, setEditingRule] = useState<MasterEarningRule | null>(null)
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all')
  const [deactivateTarget, setDeactivateTarget] = useState<MasterEarningRule | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const openCreate = (calculationType: EarningCalculationType = 'fixed_monthly') => {
    setEditingRule(null)
    setDefaultCalculationType(calculationType)
    setDialogOpen(true)
  }

  const openEdit = (rule: MasterEarningRule) => {
    setEditingRule(rule)
    setDefaultCalculationType(rule.calculationType)
    setDialogOpen(true)
  }

  const handleSubmit = async (values: MasterEarningFormValues) => {
    const res = await fetch(editingRule ? `${ENDPOINT}/${editingRule.id}` : ENDPOINT, {
      method: editingRule ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(toPayload(values)),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) return (body.error as string) ?? 'Failed to save earning rule'

    await mutate()
    setDialogOpen(false)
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
  const activeCount = useMemo(
    () => allRules.filter((rule) => rule.status === 'active').length,
    [allRules],
  )
  const inactiveCount = allRules.length - activeCount

  const visibleRules = useMemo(() => {
    if (statusFilter === 'all') return allRules
    return allRules.filter((rule) => rule.status === statusFilter)
  }, [allRules, statusFilter])

  const groupsWithRules = useMemo(
    () =>
      earningCalculationGroups
        .map((group) => ({
          group,
          rules: visibleRules.filter((rule) => rule.calculationType === group.id),
        }))
        .filter(({ rules }) => rules.length > 0),
    [visibleRules],
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex rounded-lg bg-muted p-0.5"
          role="group"
          aria-label="Filter earning rules by status"
        >
          {(
            [
              { id: 'all', label: `All (${allRules.length})` },
              { id: 'active', label: `Active (${activeCount})` },
              { id: 'inactive', label: `Inactive (${inactiveCount})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setStatusFilter(item.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors tabular-nums ${
                statusFilter === item.id
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <Button onClick={() => openCreate('fixed_monthly')} disabled={!data} className="gap-2">
          <Plus className="h-4 w-4" />
          Add Earning Rule
        </Button>
      </div>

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

      {data && allRules.length > 0 && groupsWithRules.length === 0 && (
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          No {statusFilter} earning rules found.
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
        open={dialogOpen}
        rule={editingRule}
        defaultCalculationType={defaultCalculationType}
        onOpenChange={setDialogOpen}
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
