'use client'

import { useState } from 'react'
import { Loader2, Save } from 'lucide-react'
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
import { formatDate, formatRupiah, type PositionRow } from './types'

export interface AllowanceTarget {
  siteId: string
  siteName: string
  minimumWage: number
  row: PositionRow
}

interface AllowanceDialogProps {
  target: AllowanceTarget | null
  onOpenChange: (open: boolean) => void
  onSubmit: (siteId: string, positionId: string, positionAllowance: number) => Promise<string | null>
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
  const [value, setValue] = useState(preset ? String(preset.positionAllowance) : '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const allowance = value === '' ? null : Number(value)
  const isFirstAllowance = target.row.current === null

  const handleSave = async () => {
    if (allowance === null) {
      setError('Enter a position allowance (use 0 for none)')
      return
    }
    setSaving(true)
    setError(null)
    const message = await onSubmit(target.siteId, target.row.positionId, allowance)
    setSaving(false)
    if (message) setError(message)
  }

  return (
    <>
      <DialogHeader className="shrink-0">
        <DialogTitle>Set Position Allowance</DialogTitle>
        <DialogDescription>
          {target.row.positionName} · {target.siteName}
        </DialogDescription>
      </DialogHeader>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto py-1 pr-1">
        <div className="rounded-lg border bg-muted/20 p-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
              Position Allowance
            </span>
            <span className="text-xs text-muted-foreground tabular-nums">
              Base Salary: {formatRupiah(target.minimumWage)}
            </span>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="position-allowance" className="text-xs">
              Allowance Amount (Rp)
            </Label>
            <Input
              id="position-allowance"
              inputMode="numeric"
              autoComplete="off"
              className="bg-background tabular-nums"
              placeholder="e.g. 1000000"
              value={value}
              onChange={(e) => setValue(e.target.value.replace(/\D/g, ''))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) handleSave()
              }}
            />
          </div>
        </div>

        <div className="rounded-lg border bg-muted/10 p-3.5 text-sm space-y-2">
          <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            Total Salary Preview
          </p>
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Base Salary</span>
            <span className="tabular-nums text-foreground">{formatRupiah(target.minimumWage)}</span>
          </div>
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Position Allowance</span>
            <span className="tabular-nums text-foreground">{formatRupiah(allowance ?? 0)}</span>
          </div>
          <div className="flex items-center justify-between border-t pt-2">
            <span className="text-xs font-medium text-emerald-800">Total Salary</span>
            <span className="text-base font-bold tabular-nums text-emerald-700">
              {formatRupiah(target.minimumWage + (allowance ?? 0))}
            </span>
          </div>
        </div>

        <div className="rounded-lg bg-muted/50 px-3.5 py-2.5 text-xs text-muted-foreground">
          {isFirstAllowance
            ? `No allowance has been set for this position yet, so this one applies immediately (from ${formatDate(target.row.pendingEffectiveDate)}).`
            : `This change takes effect on ${formatDate(target.row.pendingEffectiveDate)}. The current allowance stays in use until then.`}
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
