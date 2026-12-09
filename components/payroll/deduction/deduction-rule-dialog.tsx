'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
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
    <form onSubmit={submit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="deduction-name">Deduction Name</Label>
        <Input
          id="deduction-name"
          required
          value={form.name}
          onChange={(e) => update('name', e.target.value)}
          placeholder="e.g., BPJS Kesehatan"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="deduction-category">Category</Label>
        <Select value={form.type} onValueChange={(v) => update('type', v as DeductionType)}>
          <SelectTrigger id="deduction-category">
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

      <div className="space-y-2">
        <Label>Calculation Method</Label>
        <div
          className="grid grid-cols-2 rounded-lg border bg-muted p-0.5"
          role="group"
          aria-label="Calculation method"
        >
          <button
            type="button"
            onClick={() => update('deductionType', 'percentage')}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              form.deductionType === 'percentage'
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Percentage (%)
          </button>
          <button
            type="button"
            onClick={() => update('deductionType', 'fixed_amount')}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              form.deductionType === 'fixed_amount'
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Fixed Amount (Rp)
          </button>
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="deduction-value">Value</Label>
        <div className="flex items-center overflow-hidden rounded-md border border-input bg-background focus-within:ring-2 focus-within:ring-ring">
          {form.deductionType === 'fixed_amount' && (
            <span className="flex h-9 items-center border-r bg-muted px-3 text-xs font-semibold text-muted-foreground">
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
            className="border-0 tabular-nums shadow-none focus-visible:ring-0"
          />
          {form.deductionType === 'percentage' && (
            <span className="flex h-9 items-center border-l bg-muted px-3 text-xs font-semibold text-muted-foreground">
              %
            </span>
          )}
        </div>
        {hasValidPreview && (
          <p className="text-xs text-muted-foreground tabular-nums">
            Preview: {formattedPreview}
          </p>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="deduction-status">Status</Label>
        <Select
          value={form.status}
          onValueChange={(v) => update('status', v as DeductionRuleFormValues['status'])}
        >
          <SelectTrigger id="deduction-status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="inactive">Inactive</SelectItem>
          </SelectContent>
        </Select>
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
        <Button type="submit" disabled={saving}>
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
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{rule ? 'Edit Deduction Rule' : 'Add Deduction Rule'}</DialogTitle>
          <DialogDescription>
            Configure a master deduction rule. Site assignments are managed in Payroll Management.
          </DialogDescription>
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
