'use client'

import { useState } from 'react'
import { Loader2, RotateCcw, Save } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { formatRupiah, type PositionRow } from './types'

export interface AllowanceTarget {
  siteId: string
  siteName: string
  siteBaseSalary: number
  row: PositionRow
}

interface AllowanceDialogProps {
  target: AllowanceTarget | null
  onOpenChange: (open: boolean) => void
  onSubmit: (
    siteId: string,
    positionId: string,
    positionAllowance: number,
    customBaseSalary: number | null,
  ) => Promise<string | null>
}

export function AllowanceDialog({ target, onOpenChange, onSubmit }: AllowanceDialogProps) {
  const formKey = target ? `${target.siteId}:${target.row.positionId}` : 'closed'

  return (
    <Dialog open={target !== null} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col overflow-hidden sm:max-w-lg">
        {target && (
          <AllowanceDialogForm
            key={formKey}
            target={target}
            onCancel={() => onOpenChange(false)}
            onSubmit={onSubmit}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function AllowanceDialogForm({
  target,
  onCancel,
  onSubmit,
}: {
  target: AllowanceTarget
  onCancel: () => void
  onSubmit: AllowanceDialogProps['onSubmit']
}) {
  const preset = target.row.scheduled ?? target.row.current
  const [baseValue, setBaseValue] = useState(
    preset ? String(preset.baseSalary) : String(target.siteBaseSalary),
  )
  const [allowanceValue, setAllowanceValue] = useState(
    preset ? String(preset.positionAllowance) : '',
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const baseSalary = baseValue === '' ? null : Number(baseValue)
  const allowance = allowanceValue === '' ? null : Number(allowanceValue)
  const isModifiedFromDefault = baseSalary !== target.siteBaseSalary

  const handleResetDefault = () => {
    setBaseValue(String(target.siteBaseSalary))
    setError(null)
  }

  const handleSave = async () => {
    if (saving) return
    if (baseSalary === null || baseSalary <= 0) {
      setError('Enter a base salary greater than 0')
      return
    }
    if (allowance === null) {
      setError('Enter a position allowance (use 0 for none)')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const customBaseSalary = baseSalary === target.siteBaseSalary ? null : baseSalary
      const message = await onSubmit(target.siteId, target.row.positionId, allowance, customBaseSalary)
      if (message) setError(message)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save position salary')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <DialogHeader className="shrink-0">
        <DialogTitle>Set Position Salary</DialogTitle>
        <DialogDescription>
          {target.row.positionName} · {target.siteName}
        </DialogDescription>
      </DialogHeader>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto py-1">
        <div className="rounded-lg border bg-muted/20 p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
              Salary Components
            </span>
            {isModifiedFromDefault && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleResetDefault}
                className="h-6 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
              >
                <RotateCcw className="h-3 w-3" />
                Reset to default
              </Button>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="position-base-salary" className="text-xs">
                Base Salary (Rp)
              </Label>
              <Input
                id="position-base-salary"
                inputMode="numeric"
                autoComplete="off"
                className="bg-background tabular-nums"
                placeholder="e.g. 5000000"
                value={baseValue}
                onChange={(e) => setBaseValue(e.target.value.replace(/\D/g, ''))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) handleSave()
                }}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="position-allowance" className="text-xs">
                Position Allowance (Rp)
              </Label>
              <Input
                id="position-allowance"
                inputMode="numeric"
                autoComplete="off"
                className="bg-background tabular-nums"
                placeholder="e.g. 1000000"
                value={allowanceValue}
                onChange={(e) => setAllowanceValue(e.target.value.replace(/\D/g, ''))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) handleSave()
                }}
              />
            </div>
          </div>
        </div>

        <div className="rounded-lg border bg-muted/10 p-3.5 text-sm space-y-2">
          <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            Total Salary Preview
          </p>
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Base Salary</span>
            <span className="tabular-nums text-foreground">{formatRupiah(baseSalary ?? 0)}</span>
          </div>
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Position Allowance</span>
            <span className="tabular-nums text-foreground">{formatRupiah(allowance ?? 0)}</span>
          </div>
          <div className="flex items-center justify-between border-t pt-2">
            <span className="text-xs font-medium text-emerald-800">Total Salary</span>
            <span className="text-base font-bold tabular-nums text-emerald-700">
              {formatRupiah((baseSalary ?? 0) + (allowance ?? 0))}
            </span>
          </div>
        </div>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>

      <DialogFooter className="shrink-0 border-t pt-3">
        <Button variant="outline" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
        <Button onClick={handleSave} disabled={saving} className="gap-2">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Save
        </Button>
      </DialogFooter>
    </>
  )
}
