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
import { formatDate, formatRupiah, type SiteWage } from './types'

interface MinimumWageDialogProps {
  site: SiteWage | null
  onOpenChange: (open: boolean) => void
  onSubmit: (siteId: string, minimumWage: number) => Promise<string | null>
}

export function MinimumWageDialog({ site, onOpenChange, onSubmit }: MinimumWageDialogProps) {
  return (
    <Dialog open={site !== null} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col overflow-hidden sm:max-w-lg">
        {site && (
          <MinimumWageDialogForm
            key={site.siteId}
            site={site}
            onCancel={() => onOpenChange(false)}
            onSubmit={onSubmit}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function MinimumWageDialogForm({
  site,
  onCancel,
  onSubmit,
}: {
  site: SiteWage
  onCancel: () => void
  onSubmit: MinimumWageDialogProps['onSubmit']
}) {
  const preset = site.scheduled?.minimumWage ?? site.current?.minimumWage
  const [value, setValue] = useState(preset ? String(preset) : '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const amount = Number(value)
  const isFirstWage = site.current === null

  const handleSave = async () => {
    if (!amount || amount <= 0) {
      setError('Enter a base salary greater than 0')
      return
    }
    setSaving(true)
    setError(null)
    const message = await onSubmit(site.siteId, amount)
    setSaving(false)
    if (message) setError(message)
  }

  return (
    <>
      <DialogHeader className="shrink-0">
        <DialogTitle>Set Base Salary</DialogTitle>
        <DialogDescription>
          {site.siteName} ({site.siteCode})
        </DialogDescription>
      </DialogHeader>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto py-1 pr-1">
        <div className="rounded-lg border bg-muted/20 p-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
              Base Salary
            </span>
            {site.current && (
              <span className="text-xs text-muted-foreground tabular-nums">
                Current: {formatRupiah(site.current.minimumWage)}
              </span>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="minimum-wage" className="text-xs">
              Amount (Rp)
            </Label>
            <Input
              id="minimum-wage"
              inputMode="numeric"
              autoComplete="off"
              className="bg-background tabular-nums"
              placeholder="e.g. 5000000"
              value={value}
              onChange={(e) => setValue(e.target.value.replace(/\D/g, ''))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) handleSave()
              }}
            />
          </div>
        </div>

        <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/40 p-3.5 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-emerald-800/80">Base Salary Preview</span>
            <span className="text-base font-bold tabular-nums text-emerald-700">
              {amount > 0 ? formatRupiah(amount) : 'Rp 0'}
            </span>
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">
            {isFirstWage
              ? `No base salary has been set for this site yet, so this one applies immediately (from ${formatDate(site.pendingEffectiveDate)}).`
              : `Takes effect on ${formatDate(site.pendingEffectiveDate)}. Current base salary remains active until then.`}
          </p>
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
