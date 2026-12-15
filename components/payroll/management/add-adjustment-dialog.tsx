'use client'

import { useMemo, useState } from 'react'
import { Check, ChevronsUpDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import type { SiteEmployeeCalculation } from './site-detail-api-types'

export type AdjustmentCategoryOption = 'bonus' | 'deduction'

export interface AdjustmentFormState {
  userId: string
  category: AdjustmentCategoryOption
  amount: string
  reason: string
}

interface AddAdjustmentDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  employees: SiteEmployeeCalculation[]
  form: AdjustmentFormState
  onFormChange: (updater: (prev: AdjustmentFormState) => AdjustmentFormState) => void
  saving: boolean
  onSubmit: () => Promise<void>
}

export function AddAdjustmentDialog({
  open,
  onOpenChange,
  employees,
  form,
  onFormChange,
  saving,
  onSubmit,
}: AddAdjustmentDialogProps) {
  const [comboboxOpen, setComboboxOpen] = useState(false)
  const [employeeSearch, setEmployeeSearch] = useState('')

  const selectedEmployee = useMemo(
    () => employees.find((emp) => emp.userId === form.userId) ?? null,
    [employees, form.userId],
  )

  const filteredEmployees = useMemo(() => {
    const query = employeeSearch.trim().toLowerCase()
    if (!query) return employees
    return employees.filter(
      (emp) =>
        emp.name.toLowerCase().includes(query) ||
        (emp.employeeCode?.toLowerCase().includes(query) ?? false) ||
        emp.position.toLowerCase().includes(query),
    )
  }, [employeeSearch, employees])

  const parsedAmount = Number(form.amount)
  const isValid =
    Boolean(form.userId) &&
    Number.isFinite(parsedAmount) &&
    parsedAmount > 0 &&
    Boolean(form.reason.trim())

  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setComboboxOpen(false)
      setEmployeeSearch('')
    }
    onOpenChange(nextOpen)
  }

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Add Individual Adjustment</DialogTitle>
          <DialogDescription className="sr-only">
            Tambahkan adjustment earning atau deduction untuk satu karyawan pada periode ini.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4 py-1">
          {/* Row 1: Searchable Employee Picker */}
          <div className="flex flex-col gap-1.5">
            <Label>Karyawan</Label>
            <Popover open={comboboxOpen} onOpenChange={setComboboxOpen} modal={true}>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  role="combobox"
                  aria-expanded={comboboxOpen}
                  className="h-10 w-full justify-between px-3 font-normal"
                >
                  <span
                    className={cn(
                      'truncate text-left',
                      !selectedEmployee && 'text-muted-foreground',
                    )}
                  >
                    {selectedEmployee
                      ? `${selectedEmployee.employeeCode ? `${selectedEmployee.employeeCode} - ` : ''}${selectedEmployee.name} (${selectedEmployee.position})`
                      : 'Cari nama, NIK, atau jabatan karyawan...'}
                  </span>
                  <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                className="w-[var(--radix-popover-trigger-width)] p-0"
                align="start"
              >
                <Command shouldFilter={false}>
                  <CommandInput
                    placeholder="Ketik nama, NIK, atau jabatan..."
                    value={employeeSearch}
                    onValueChange={setEmployeeSearch}
                  />
                  <CommandList
                    className="max-h-60"
                    onWheel={(e) => e.stopPropagation()}
                  >
                    <CommandEmpty className="py-6 text-center text-xs text-muted-foreground">
                      Karyawan tidak ditemukan
                    </CommandEmpty>
                    <CommandGroup>
                      {filteredEmployees.map((emp) => {
                        const isSelected = emp.userId === form.userId
                        return (
                          <CommandItem
                            key={emp.userId}
                            value={emp.userId}
                            onSelect={() => {
                              onFormChange((prev) => ({ ...prev, userId: emp.userId }))
                              setComboboxOpen(false)
                              setEmployeeSearch('')
                            }}
                            className="flex items-center justify-between gap-2"
                          >
                            <div className="flex min-w-0 flex-col">
                              <span className="truncate font-medium">
                                {emp.employeeCode ? `${emp.employeeCode} - ` : ''}
                                {emp.name}
                              </span>
                              <span className="truncate text-xs text-muted-foreground">
                                {emp.position}
                              </span>
                            </div>
                            <Check
                              className={cn(
                                'size-4 shrink-0 text-primary',
                                isSelected ? 'opacity-100' : 'opacity-0',
                              )}
                            />
                          </CommandItem>
                        )
                      })}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
          </div>

          {/* Row 2: Type (Earning / Deduction) + Nominal side-by-side */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label>Kategori</Label>
              <div
                role="radiogroup"
                aria-label="Kategori adjustment"
                className="grid h-10 grid-cols-2 gap-1 rounded-md border bg-muted/40 p-1"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={form.category === 'bonus'}
                  onClick={() => onFormChange((prev) => ({ ...prev, category: 'bonus' }))}
                  className={cn(
                    'flex items-center justify-center rounded-sm px-3 text-sm font-medium transition-colors',
                    form.category === 'bonus'
                      ? 'bg-background text-emerald-700 shadow-xs ring-1 ring-emerald-200'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  Earning (+)
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={form.category === 'deduction'}
                  onClick={() => onFormChange((prev) => ({ ...prev, category: 'deduction' }))}
                  className={cn(
                    'flex items-center justify-center rounded-sm px-3 text-sm font-medium transition-colors',
                    form.category === 'deduction'
                      ? 'bg-background text-red-700 shadow-xs ring-1 ring-red-200'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  Deduction (-)
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="adj-amount">Nominal (Rp)</Label>
              <Input
                id="adj-amount"
                type="number"
                min={1}
                placeholder="250000"
                className="h-10 tabular-nums"
                value={form.amount}
                onChange={(e) => onFormChange((prev) => ({ ...prev, amount: e.target.value }))}
              />
            </div>
          </div>

          {/* Row 3: Reason */}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="adj-reason">Keterangan / Alasan</Label>
            <Textarea
              id="adj-reason"
              rows={2}
              placeholder={
                form.category === 'deduction'
                  ? 'Contoh: Potongan kasbon atau kerusakan inventaris'
                  : 'Contoh: Insentif target pengamanan event'
              }
              value={form.reason}
              onChange={(e) => onFormChange((prev) => ({ ...prev, reason: e.target.value }))}
            />
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => handleDialogOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={saving || !isValid} onClick={onSubmit}>
            {saving ? 'Menyimpan...' : 'Save Adjustment'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
