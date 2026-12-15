'use client'

import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'

interface PositionOption {
  id: string
  name: string
}

interface PositionMultiSelectProps {
  positions: PositionOption[]
  /** null means "Semua Jabatan"; string[] means specific selected position IDs */
  value: string[] | null
  disabled?: boolean
  ariaLabel?: string
  onApply: (nextValue: string[] | null) => Promise<void> | void
}

function sameSelection(a: string[] | null, bAll: boolean, bIds: string[]): boolean {
  if (a === null) return bAll
  if (bAll) return false
  if (a.length !== bIds.length) return false
  const setA = new Set(a)
  return bIds.every((id) => setA.has(id))
}

export function PositionMultiSelect({
  positions,
  value,
  disabled = false,
  ariaLabel = 'Pilih jabatan',
  onApply,
}: PositionMultiSelectProps) {
  const [open, setOpen] = useState(false)
  const [draftAll, setDraftAll] = useState<boolean>(value === null)
  const [draftIds, setDraftIds] = useState<string[]>(value ?? [])

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setDraftAll(value === null)
      setDraftIds(value ?? [])
    }
    setOpen(nextOpen)
  }

  const handleToggleAll = (checked: boolean | 'indeterminate') => {
    if (checked === true) {
      setDraftAll(true)
      setDraftIds([])
    } else if (positions.length > 0) {
      setDraftAll(false)
      setDraftIds([])
    }
  }

  const handleTogglePosition = (posId: string) => {
    setDraftAll(false)
    setDraftIds((prev) =>
      prev.includes(posId) ? prev.filter((id) => id !== posId) : [...prev, posId],
    )
  }

  const hasSelection = draftAll || draftIds.length > 0
  const hasChanges = !sameSelection(value, draftAll, draftIds)
  const canApply = !disabled && hasSelection && hasChanges

  const handleApply = () => {
    if (!canApply) return
    const nextValue = draftAll ? null : draftIds
    setOpen(false)
    void onApply(nextValue)
  }

  const positionNameMap = new Map(positions.map((p) => [p.id, p.name]))
  const selectedNames =
    value === null
      ? []
      : value
          .map((id) => positionNameMap.get(id))
          .filter((name): name is string => Boolean(name))

  let triggerLabel = 'Semua Jabatan'
  if (value !== null) {
    if (selectedNames.length === 1) {
      triggerLabel = selectedNames[0]
    } else if (selectedNames.length > 1) {
      triggerLabel = `${selectedNames[0]} +${selectedNames.length - 1}`
    } else if (value.length > 0) {
      triggerLabel = `${value.length} Jabatan`
    }
  }

  const fullTitle =
    value === null
      ? 'Semua Jabatan'
      : selectedNames.length > 0
        ? selectedNames.join(', ')
        : triggerLabel

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          title={fullTitle}
          aria-label={ariaLabel}
          className={cn(
            'h-7 w-[156px] justify-between gap-1.5 px-2.5 text-xs font-normal shadow-none',
            value !== null && 'border-primary/40 bg-primary/5 text-foreground',
          )}
        >
          <span className="truncate">{triggerLabel}</span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </Button>
      </PopoverTrigger>

      <PopoverContent align="end" sideOffset={6} className="w-[228px] p-0">
        <label className="flex cursor-pointer items-center gap-2 px-2.5 py-2 text-xs font-medium hover:bg-accent/60">
          <Checkbox
            checked={draftAll}
            onCheckedChange={handleToggleAll}
            className="border-muted-foreground/45 bg-background"
          />
          <span className="truncate">Semua Jabatan</span>
        </label>

        <Separator />

        <div className="max-h-[184px] overflow-y-auto py-1">
          {positions.length === 0 ? (
            <div className="px-2.5 py-2 text-xs text-muted-foreground">
              Belum ada jabatan aktif di site ini.
            </div>
          ) : (
            positions.map((pos) => {
              const isChecked = !draftAll && draftIds.includes(pos.id)
              return (
                <label
                  key={pos.id}
                  className="flex cursor-pointer items-center gap-2 px-2.5 py-1.5 text-xs hover:bg-accent/60"
                >
                  <Checkbox
                    checked={isChecked}
                    onCheckedChange={() => handleTogglePosition(pos.id)}
                    className="border-muted-foreground/45 bg-background"
                  />
                  <span className="truncate">{pos.name}</span>
                </label>
              )
            })
          )}
        </div>

        <Separator />

        <div className="flex items-center justify-between gap-2 bg-muted/30 px-2.5 py-1.5">
          <span
            className={cn(
              'text-[11px] tabular-nums',
              !hasSelection ? 'font-medium text-destructive' : 'text-muted-foreground',
            )}
          >
            {draftAll
              ? 'Semua posisi'
              : draftIds.length === 0
                ? 'Pilih min. 1'
                : `${draftIds.length} dipilih`}
          </span>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-xs"
              onClick={() => setOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-6 px-2.5 text-xs"
              disabled={!canApply}
              onClick={handleApply}
            >
              Apply
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
