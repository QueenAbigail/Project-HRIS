'use client'

import { useState } from 'react'
import { Save } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ordinalHour } from '@/lib/overtime-rules'
import {
  overtimeTypeGroups,
  type OvertimeRule,
  type OvertimeRuleFormValues,
  type OvertimeType,
} from './types'

function getInitialForm(rule: OvertimeRule | null, defaultType: OvertimeType): OvertimeRuleFormValues {
  if (rule) {
    return {
      type: rule.type,
      hour: String(rule.hour),
      multiplier: String(rule.multiplier),
      description: rule.description,
      status: rule.status,
    }
  }
  return {
    type: defaultType,
    hour: '',
    multiplier: '1.5',
    description: '',
    status: 'active',
  }
}

function OvertimeRuleForm({
  rule,
  defaultType,
  onCancel,
  onSubmit,
}: {
  rule: OvertimeRule | null
  defaultType: OvertimeType
  onCancel: () => void
  onSubmit: (values: OvertimeRuleFormValues) => Promise<string | null>
}) {
  const [form, setForm] = useState<OvertimeRuleFormValues>(() => getInitialForm(rule, defaultType))
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const update = <K extends keyof OvertimeRuleFormValues>(key: K, value: OvertimeRuleFormValues[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const parsedHour = Number(form.hour)
  const parsedMult = Number(form.multiplier)
  const hasPreview =
    form.hour.trim() !== '' &&
    Number.isInteger(parsedHour) &&
    parsedHour >= 1 &&
    form.multiplier.trim() !== '' &&
    Number.isFinite(parsedMult) &&
    parsedMult > 0

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setError(null)
    const result = await onSubmit(form)
    if (result) {
      setError(result)
      setSaving(false)
      return
    }
    setSaving(false)
    onCancel()
  }

  return (
    <form onSubmit={submit} className="space-y-4 pt-1">
      <div className="space-y-3 rounded-lg border bg-muted/20 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            Rule Identity
          </span>
          <span className="text-xs text-muted-foreground">Overtime category & availability</span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="space-y-1.5 sm:col-span-8">
            <Label htmlFor="overtime-type" className="text-xs">
              Overtime Type
            </Label>
            <Select value={form.type} onValueChange={(v) => update('type', v as OvertimeType)}>
              <SelectTrigger id="overtime-type" className="w-full bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {overtimeTypeGroups.map((group) => (
                  <SelectItem key={group.id} value={group.id}>
                    {group.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5 sm:col-span-4">
            <Label htmlFor="overtime-status" className="text-xs">
              Status
            </Label>
            <Select
              value={form.status}
              onValueChange={(v) => update('status', v as OvertimeRuleFormValues['status'])}
            >
              <SelectTrigger id="overtime-status" className="w-full bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="active">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-emerald-500" />
                    Active
                  </span>
                </SelectItem>
                <SelectItem value="inactive">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-muted-foreground/40" />
                    Inactive
                  </span>
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      <div className="space-y-3 rounded-lg border bg-muted/20 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            Multiplier Tier
          </span>
          {hasPreview && (
            <span className="text-xs font-medium text-muted-foreground tabular-nums">
              Preview: {ordinalHour(parsedHour)} hour &rarr; {parsedMult}x
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="space-y-1.5 sm:col-span-3">
            <Label htmlFor="overtime-hour" className="text-xs">
              Hour
            </Label>
            <Input
              id="overtime-hour"
              type="number"
              min="1"
              max="24"
              step="1"
              required
              value={form.hour}
              onChange={(e) => update('hour', e.target.value)}
              placeholder="e.g., 1"
              className="bg-background tabular-nums"
            />
          </div>

          <div className="space-y-1.5 sm:col-span-4">
            <Label htmlFor="overtime-multiplier" className="text-xs">
              Multiplier
            </Label>
            <div className="flex h-9 items-center overflow-hidden rounded-md border border-input bg-background focus-within:ring-2 focus-within:ring-ring">
              <Input
                id="overtime-multiplier"
                type="number"
                min="0.01"
                max="9.99"
                step="0.01"
                required
                value={form.multiplier}
                onChange={(e) => update('multiplier', e.target.value)}
                placeholder="e.g., 1.5"
                className="h-full border-0 bg-transparent tabular-nums shadow-none focus-visible:ring-0"
              />
              <span className="flex h-full items-center border-l bg-muted px-3 text-xs font-semibold text-muted-foreground">
                x
              </span>
            </div>
          </div>

          <div className="space-y-1.5 sm:col-span-5">
            <Label htmlFor="overtime-description" className="text-xs">
              Description
            </Label>
            <Input
              id="overtime-description"
              value={form.description}
              onChange={(e) => update('description', e.target.value)}
              placeholder="e.g., 1st Hour"
              className="bg-background"
            />
          </div>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving} className="gap-2">
          <Save className="h-4 w-4" />
          {saving ? 'Saving...' : 'Save Rule'}
        </Button>
      </div>
    </form>
  )
}

export function OvertimeRuleDialog({
  open,
  rule,
  defaultType = 'overtime_weekly',
  onOpenChange,
  onSubmit,
}: {
  open: boolean
  rule: OvertimeRule | null
  defaultType?: OvertimeType
  onOpenChange: (open: boolean) => void
  onSubmit: (values: OvertimeRuleFormValues) => Promise<string | null>
}) {
  const formKey = `${rule?.id ?? 'new'}-${defaultType}-${open ? 'open' : 'closed'}`

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{rule ? 'Edit Multiplier Rule' : 'Add Multiplier Rule'}</DialogTitle>
        </DialogHeader>

        {open && (
          <OvertimeRuleForm
            key={formKey}
            rule={rule}
            defaultType={defaultType}
            onCancel={() => onOpenChange(false)}
            onSubmit={onSubmit}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
