'use client'

import { useState } from 'react'
import { Save } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  deductionTypeGroups,
  type DeductionRule,
  type DeductionRuleFormValues,
  type DeductionType,
} from './types'

function getInitialForm(rule: DeductionRule | null, defaultType: DeductionType): DeductionRuleFormValues {
  if (rule) {
    return {
      name: rule.name,
      type: rule.type,
      deductionType: rule.deductionType,
      value: String(rule.value),
      status: rule.status,
    }
  }
  return {
    name: '',
    type: defaultType,
    deductionType: 'percentage',
    value: '',
    status: 'active',
  }
}

function DeductionRuleForm({
  rule,
  defaultType,
  onCancel,
  onSubmit,
}: {
  rule: DeductionRule | null
  defaultType: DeductionType
  onCancel: () => void
  onSubmit: (values: DeductionRuleFormValues) => Promise<string | null>
}) {
  const [form, setForm] = useState<DeductionRuleFormValues>(() => getInitialForm(rule, defaultType))
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const update = <K extends keyof DeductionRuleFormValues>(key: K, value: DeductionRuleFormValues[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const numericValue = Number(form.value)
  const hasValidPreview = form.value.trim() !== '' && Number.isFinite(numericValue) && numericValue >= 0
  const formattedPreview =
    form.deductionType === 'percentage'
      ? `${numericValue}% of salary base`
      : `Rp ${numericValue.toLocaleString('id-ID')} / month`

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
          <span className="text-xs text-muted-foreground">Name, category & availability</span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="space-y-1.5 sm:col-span-6">
            <Label htmlFor="deduction-name" className="text-xs">
              Deduction Name
            </Label>
            <Input
              id="deduction-name"
              required
              value={form.name}
              onChange={(e) => update('name', e.target.value)}
              placeholder="e.g., BPJS Kesehatan"
              className="bg-background"
            />
          </div>

          <div className="space-y-1.5 sm:col-span-3">
            <Label htmlFor="deduction-category" className="text-xs">
              Category
            </Label>
            <Select value={form.type} onValueChange={(v) => update('type', v as DeductionType)}>
              <SelectTrigger id="deduction-category" className="w-full bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {deductionTypeGroups.map((group) => (
                  <SelectItem key={group.id} value={group.id}>
                    {group.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5 sm:col-span-3">
            <Label htmlFor="deduction-status" className="text-xs">
              Status
            </Label>
            <Select
              value={form.status}
              onValueChange={(v) => update('status', v as DeductionRuleFormValues['status'])}
            >
              <SelectTrigger id="deduction-status" className="w-full bg-background">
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
            Calculation & Value
          </span>
          {hasValidPreview && (
            <span className="text-xs font-medium text-muted-foreground tabular-nums">
              Preview: {formattedPreview}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label className="text-xs">Calculation Method</Label>
            <div
              className="grid h-9 grid-cols-2 rounded-md border bg-muted p-0.5"
              role="group"
              aria-label="Calculation method"
            >
              <button
                type="button"
                onClick={() => update('deductionType', 'percentage')}
                className={`rounded-sm px-2.5 text-xs font-medium transition-colors ${
                  form.deductionType === 'percentage'
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Percentage (%)
              </button>
              <button
                type="button"
                onClick={() => update('deductionType', 'fixed_amount')}
                className={`rounded-sm px-2.5 text-xs font-medium transition-colors ${
                  form.deductionType === 'fixed_amount'
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Fixed Amount (Rp)
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="deduction-value" className="text-xs">
              Value
            </Label>
            <div className="flex h-9 items-center overflow-hidden rounded-md border border-input bg-background focus-within:ring-2 focus-within:ring-ring">
              {form.deductionType === 'fixed_amount' && (
                <span className="flex h-full items-center border-r bg-muted px-3 text-xs font-semibold text-muted-foreground">
                  Rp
                </span>
              )}
              <Input
                id="deduction-value"
                type="number"
                min="0"
                max={form.deductionType === 'percentage' ? '100' : undefined}
                step={form.deductionType === 'percentage' ? '0.01' : '1'}
                required
                value={form.value}
                onChange={(e) => update('value', e.target.value)}
                placeholder={form.deductionType === 'percentage' ? 'e.g., 1' : 'e.g., 100000'}
                className="h-full border-0 bg-transparent tabular-nums shadow-none focus-visible:ring-0"
              />
              {form.deductionType === 'percentage' && (
                <span className="flex h-full items-center border-l bg-muted px-3 text-xs font-semibold text-muted-foreground">
                  %
                </span>
              )}
            </div>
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

export function DeductionRuleDialog({
  open,
  rule,
  defaultType = 'tax',
  onOpenChange,
  onSubmit,
}: {
  open: boolean
  rule: DeductionRule | null
  defaultType?: DeductionType
  onOpenChange: (open: boolean) => void
  onSubmit: (values: DeductionRuleFormValues) => Promise<string | null>
}) {
  const formKey = `${rule?.id ?? 'new'}-${defaultType}-${open ? 'open' : 'closed'}`

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{rule ? 'Edit Deduction Rule' : 'Add Deduction Rule'}</DialogTitle>
        </DialogHeader>

        {open && (
          <DeductionRuleForm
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
