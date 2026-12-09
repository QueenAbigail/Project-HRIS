'use client'

import { useState } from 'react'
import { Save } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { EARNING_UNIT_LABELS } from '@/lib/payroll-earnings'
import type {
  EarningCalculationType,
  EarningRuleStatus,
  MasterEarningFormValues,
  MasterEarningRule,
} from './types'

function getInitialForm(
  rule: MasterEarningRule | null,
  defaultCalculationType: EarningCalculationType,
): MasterEarningFormValues {
  if (rule) {
    return {
      name: rule.name,
      calculationType: rule.calculationType,
      amount: String(rule.amount),
      isTaxable: rule.isTaxable,
      status: rule.status,
    }
  }
  return {
    name: '',
    calculationType: defaultCalculationType,
    amount: '',
    isTaxable: true,
    status: 'active',
  }
}

function EarningRuleForm({
  rule,
  defaultCalculationType,
  onCancel,
  onSubmit,
}: {
  rule: MasterEarningRule | null
  defaultCalculationType: EarningCalculationType
  onCancel: () => void
  onSubmit: (values: MasterEarningFormValues) => Promise<string | null>
}) {
  const [form, setForm] = useState<MasterEarningFormValues>(() =>
    getInitialForm(rule, defaultCalculationType),
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const update = <K extends keyof MasterEarningFormValues>(
    key: K,
    value: MasterEarningFormValues[K],
  ) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const numericAmount = Number(form.amount)
  const hasValidPreview =
    form.amount.trim() !== '' && Number.isFinite(numericAmount) && numericAmount >= 0
  const formattedPreview = `Rp ${numericAmount.toLocaleString('id-ID')} ${
    EARNING_UNIT_LABELS[form.calculationType]
  }`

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
          <span className="text-xs text-muted-foreground">Name, tax &amp; availability</span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="space-y-1.5 sm:col-span-6">
            <Label htmlFor="earning-name" className="text-xs">
              Earning Name
            </Label>
            <Input
              id="earning-name"
              required
              value={form.name}
              onChange={(e) => update('name', e.target.value)}
              placeholder="e.g., Transport, Uang Makan, Tunjangan Shift"
              className="bg-background"
            />
          </div>

          <div className="space-y-1.5 sm:col-span-3">
            <Label htmlFor="earning-tax" className="text-xs">
              Tax (PPh 21)
            </Label>
            <Select
              value={form.isTaxable ? 'taxable' : 'non_taxable'}
              onValueChange={(v) => update('isTaxable', v === 'taxable')}
            >
              <SelectTrigger id="earning-tax" className="w-full bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="taxable">Taxable</SelectItem>
                <SelectItem value="non_taxable">Non-Taxable</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5 sm:col-span-3">
            <Label htmlFor="earning-status" className="text-xs">
              Status
            </Label>
            <Select
              value={form.status}
              onValueChange={(v) => update('status', v as EarningRuleStatus)}
            >
              <SelectTrigger id="earning-status" className="w-full bg-background">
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
            Calculation &amp; Amount
          </span>
          {hasValidPreview && (
            <span className="text-xs font-medium text-muted-foreground tabular-nums">
              Preview: {formattedPreview}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="space-y-1.5 sm:col-span-7">
            <Label className="text-xs">Calculation Method</Label>
            <div
              className="grid h-9 grid-cols-3 rounded-md border bg-muted p-0.5"
              role="group"
              aria-label="Calculation method"
            >
              <button
                type="button"
                onClick={() => update('calculationType', 'fixed_monthly')}
                className={`rounded-sm px-2 text-xs font-medium transition-colors ${
                  form.calculationType === 'fixed_monthly'
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Fixed Monthly
              </button>
              <button
                type="button"
                onClick={() => update('calculationType', 'per_attendance_day')}
                className={`rounded-sm px-2 text-xs font-medium transition-colors ${
                  form.calculationType === 'per_attendance_day'
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Per Day
              </button>
              <button
                type="button"
                onClick={() => update('calculationType', 'per_shift')}
                className={`rounded-sm px-2 text-xs font-medium transition-colors ${
                  form.calculationType === 'per_shift'
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Per Shift
              </button>
            </div>
          </div>

          <div className="space-y-1.5 sm:col-span-5">
            <Label htmlFor="earning-amount" className="text-xs">
              Amount (Rp)
            </Label>
            <div className="flex h-9 items-center overflow-hidden rounded-md border bg-background focus-within:ring-2 focus-within:ring-ring/50">
              <span className="flex h-full items-center border-r bg-muted px-3 text-xs font-medium text-muted-foreground">
                Rp
              </span>
              <Input
                id="earning-amount"
                type="number"
                required
                min={0}
                step={1}
                value={form.amount}
                onChange={(e) => update('amount', e.target.value)}
                placeholder="25000"
                className="h-full border-0 bg-transparent tabular-nums shadow-none focus-visible:ring-0"
              />
              <span className="flex h-full items-center border-l bg-muted px-2.5 text-xs font-medium whitespace-nowrap text-muted-foreground">
                {EARNING_UNIT_LABELS[form.calculationType]}
              </span>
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
        <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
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

export function EarningDialog({
  open,
  rule,
  defaultCalculationType,
  onOpenChange,
  onSubmit,
}: {
  open: boolean
  rule: MasterEarningRule | null
  defaultCalculationType: EarningCalculationType
  onOpenChange: (open: boolean) => void
  onSubmit: (values: MasterEarningFormValues) => Promise<string | null>
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{rule ? 'Edit Earning Rule' : 'Add Earning Rule'}</DialogTitle>
        </DialogHeader>
        {open && (
          <EarningRuleForm
            key={`${rule?.id ?? 'new'}-${defaultCalculationType}`}
            rule={rule}
            defaultCalculationType={defaultCalculationType}
            onCancel={() => onOpenChange(false)}
            onSubmit={onSubmit}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
