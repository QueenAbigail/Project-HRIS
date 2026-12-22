'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { CalendarDays } from 'lucide-react'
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
import { NationalHolidaysDialog } from '@/components/payroll/overtime/national-holidays-dialog'
import { OvertimeRuleDialog } from '@/components/payroll/overtime/overtime-rule-dialog'
import { OvertimeRuleGroup } from '@/components/payroll/overtime/overtime-rule-group'
import {
  overtimeTypeGroups,
  type NationalHolidaysResponse,
  type OvertimeRule,
  type OvertimeRuleFormValues,
  type OvertimeRulesResponse,
  type OvertimeType,
} from '@/components/payroll/overtime/types'
import { ordinalHour } from '@/lib/overtime-rules'

const ENDPOINT = '/api/payroll/overtime-rules'
const HOLIDAYS_ENDPOINT = '/api/payroll/holidays'

async function fetcher<T>(url: string): Promise<T> {
  const res = await fetch(url)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error ?? 'Failed to load data')
  return body as T
}

export function ManageOvertimeClient({
  initialRulesData,
  initialHolidaysData,
}: {
  initialRulesData?: OvertimeRulesResponse
  initialHolidaysData?: NationalHolidaysResponse
}) {
  const { data, error, isLoading, mutate } = useSWR<OvertimeRulesResponse>(ENDPOINT, fetcher, {
    fallbackData: initialRulesData,
    revalidateOnFocus: false,
    dedupingInterval: 30_000,
    revalidateOnMount: !initialRulesData,
  })
  const {
    data: holidaysData,
    mutate: mutateHolidays,
  } = useSWR<NationalHolidaysResponse>(HOLIDAYS_ENDPOINT, fetcher, {
    fallbackData: initialHolidaysData,
    revalidateOnFocus: false,
    dedupingInterval: 30_000,
    revalidateOnMount: !initialHolidaysData,
  })

  const [defaultType, setDefaultType] = useState<OvertimeType>('overtime_weekly')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [holidaysOpen, setHolidaysOpen] = useState(false)
  const [editingRule, setEditingRule] = useState<OvertimeRule | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<OvertimeRule | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const openCreate = (type: OvertimeType = 'overtime_weekly') => {
    setDefaultType(type)
    setEditingRule(null)
    setDialogOpen(true)
  }

  const openEdit = (rule: OvertimeRule) => {
    setDefaultType(rule.type)
    setEditingRule(rule)
    setDialogOpen(true)
  }

  const handleSubmit = async (values: OvertimeRuleFormValues) => {
    const res = await fetch(editingRule ? `${ENDPOINT}/${editingRule.id}` : ENDPOINT, {
      method: editingRule ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: values.type,
        hour: Number(values.hour),
        multiplier: Number(values.multiplier),
        description: values.description,
        status: values.status,
      }),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) return (body.error as string) ?? 'Failed to save overtime rule'

    await mutate()
    setDialogOpen(false)
    return null
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    setActionError(null)
    const res = await fetch(`${ENDPOINT}/${deleteTarget.id}`, { method: 'DELETE' })
    if (!res.ok) {
      const body = await res.json().catch(() => ({}))
      setActionError(body.error ?? 'Failed to delete overtime rule')
    } else {
      await mutate()
    }
    setDeleteTarget(null)
  }

  const rules = data?.rules ?? []
  const holidays = holidaysData?.holidays ?? []
  const deleteGroup = overtimeTypeGroups.find((group) => group.id === deleteTarget?.type)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-bold tracking-tight">Manage Overtime</h1>
        <Button onClick={() => setHolidaysOpen(true)} className="gap-2">
          <CalendarDays className="h-4 w-4" />
          National Holidays
        </Button>
      </div>

      {actionError && (
        <p role="alert" className="text-sm text-destructive">
          {actionError}
        </p>
      )}

      {isLoading && (
        <div className="space-y-4">
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-destructive/40 p-6 text-sm text-destructive">
          {error.message}
        </div>
      )}

      {data && (
        <div className="space-y-6">
          {overtimeTypeGroups.map((group) => (
            <OvertimeRuleGroup
              key={group.id}
              group={group}
              rules={rules.filter((rule) => rule.type === group.id)}
              onAdd={openCreate}
              onEdit={openEdit}
              onDelete={setDeleteTarget}
            />
          ))}
        </div>
      )}

      <OvertimeRuleDialog
        open={dialogOpen}
        rule={editingRule}
        defaultType={defaultType}
        onOpenChange={setDialogOpen}
        onSubmit={handleSubmit}
      />

      <NationalHolidaysDialog
        open={holidaysOpen}
        holidays={holidays}
        onOpenChange={setHolidaysOpen}
        onMutate={mutateHolidays}
      />

      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Multiplier Rule</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget &&
                `${deleteGroup?.name} - ${ordinalHour(deleteTarget.hour)} hour (${deleteTarget.multiplier}x) will be removed. If it has already been used in recorded overtime hours, it is deactivated instead so payroll history is kept.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
