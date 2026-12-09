'use client'

import { useMemo, useState } from 'react'
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Edit2,
  List,
  Plus,
  Save,
  Trash2,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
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
import { cn } from '@/lib/utils'
import type { NationalHoliday } from './types'

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]

const WEEKDAY_HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function pad2(n: number) {
  return String(n).padStart(2, '0')
}

function formatDateDisplay(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  const utc = new Date(Date.UTC(y, m - 1, d))
  return {
    dateStr: utc.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }),
    dayStr: utc.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }),
    dayShort: utc.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
    dayNum: d,
  }
}

interface NationalHolidaysDialogProps {
  open: boolean
  holidays: NationalHoliday[]
  onOpenChange: (open: boolean) => void
  onMutate: () => Promise<unknown>
}

export function NationalHolidaysDialog({
  open,
  holidays,
  onOpenChange,
  onMutate,
}: NationalHolidaysDialogProps) {
  const defaultYear = new Date().getFullYear()
  const defaultMonth = new Date().getMonth()

  const [view, setView] = useState<'calendar' | 'list'>('calendar')
  const [currentYear, setCurrentYear] = useState<number>(defaultYear)
  const [currentMonth, setCurrentMonth] = useState<number>(defaultMonth)
  const [selectedDate, setSelectedDate] = useState<string>(
    `${defaultYear}-${pad2(defaultMonth + 1)}-01`,
  )
  const [editingHolidayId, setEditingHolidayId] = useState<string | null>(null)
  const [formDate, setFormDate] = useState<string>(
    `${defaultYear}-${pad2(defaultMonth + 1)}-01`,
  )
  const [formName, setFormName] = useState<string>('')
  const [formActive, setFormActive] = useState<boolean>(true)
  const [saving, setSaving] = useState<boolean>(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<NationalHoliday | null>(null)
  const [togglingId, setTogglingId] = useState<string | null>(null)

  const yearOptions = useMemo(() => {
    const base = new Set<number>([defaultYear - 1, defaultYear, defaultYear + 1, currentYear])
    holidays.forEach((h) => base.add(h.year))
    return Array.from(base).sort((a, b) => a - b)
  }, [defaultYear, currentYear, holidays])

  const holidayByDate = useMemo(() => {
    const map = new Map<string, NationalHoliday>()
    holidays.forEach((h) => map.set(h.date, h))
    return map
  }, [holidays])

  const yearHolidays = useMemo(
    () => holidays.filter((h) => h.year === currentYear).sort((a, b) => a.date.localeCompare(b.date)),
    [holidays, currentYear],
  )

  const activeYearCount = useMemo(
    () => yearHolidays.filter((h) => h.isActive).length,
    [yearHolidays],
  )

  const monthPrefix = `${currentYear}-${pad2(currentMonth + 1)}`
  const monthHolidays = useMemo(
    () => yearHolidays.filter((h) => h.date.startsWith(monthPrefix)),
    [yearHolidays, monthPrefix],
  )

  const activeMonthCount = useMemo(
    () => monthHolidays.filter((h) => h.isActive).length,
    [monthHolidays],
  )

  const selectDate = (iso: string) => {
    setSelectedDate(iso)
    setFormError(null)
    const existing = holidayByDate.get(iso)
    if (existing) {
      setEditingHolidayId(existing.id)
      setFormDate(existing.date)
      setFormName(existing.name)
      setFormActive(existing.isActive)
    } else {
      setEditingHolidayId(null)
      setFormDate(iso)
      setFormName('')
      setFormActive(true)
    }
  }

  const resetToNew = () => {
    const fallbackIso = `${currentYear}-${pad2(currentMonth + 1)}-01`
    setEditingHolidayId(null)
    setSelectedDate(fallbackIso)
    setFormDate(fallbackIso)
    setFormName('')
    setFormActive(true)
    setFormError(null)
  }

  const stepMonth = (delta: number) => {
    let nextMonth = currentMonth + delta
    let nextYear = currentYear
    if (nextMonth < 0) {
      nextMonth = 11
      nextYear -= 1
    } else if (nextMonth > 11) {
      nextMonth = 0
      nextYear += 1
    }
    setCurrentMonth(nextMonth)
    setCurrentYear(nextYear)
  }

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setFormError(null)

    const targetUrl = editingHolidayId
      ? `/api/payroll/holidays/${editingHolidayId}`
      : '/api/payroll/holidays'
    const method = editingHolidayId ? 'PATCH' : 'POST'

    const res = await fetch(targetUrl, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date: formDate,
        name: formName,
        isActive: formActive,
      }),
    })
    const body = await res.json().catch(() => ({}))

    if (!res.ok) {
      setFormError((body.error as string) ?? 'Failed to save national holiday')
      setSaving(false)
      return
    }

    await onMutate()
    const saved: NationalHoliday | undefined = body.holiday
    if (saved) {
      const [y, m] = saved.date.split('-').map(Number)
      setCurrentYear(y)
      setCurrentMonth(m - 1)
      setSelectedDate(saved.date)
      setEditingHolidayId(saved.id)
      setFormDate(saved.date)
      setFormName(saved.name)
      setFormActive(saved.isActive)
    }
    setSaving(false)
  }

  const handleToggleActive = async (holiday: NationalHoliday) => {
    setTogglingId(holiday.id)
    setFormError(null)
    const res = await fetch(`/api/payroll/holidays/${holiday.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive: !holiday.isActive }),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) {
      setFormError((body.error as string) ?? 'Failed to update holiday status')
    } else {
      await onMutate()
      if (editingHolidayId === holiday.id) {
        setFormActive(!holiday.isActive)
      }
    }
    setTogglingId(null)
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    setFormError(null)
    const targetId = deleteTarget.id
    const res = await fetch(`/api/payroll/holidays/${targetId}`, { method: 'DELETE' })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) {
      setFormError((body.error as string) ?? 'Failed to delete national holiday')
    } else {
      await onMutate()
      if (editingHolidayId === targetId) {
        resetToNew()
      }
    }
    setDeleteTarget(null)
  }

  const firstDow = new Date(Date.UTC(currentYear, currentMonth, 1)).getUTCDay()
  const daysInMonth = new Date(Date.UTC(currentYear, currentMonth + 1, 0)).getUTCDate()

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          aria-describedby={undefined}
          className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl"
        >
          <DialogHeader className="border-b px-5 py-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3 pr-8">
              <div className="flex flex-wrap items-center gap-2.5">
                <DialogTitle className="text-lg">National Holidays</DialogTitle>
                <Badge variant="secondary" className="tabular-nums">
                  {activeYearCount} Active in {currentYear}
                </Badge>
              </div>

              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-md border bg-muted p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setView('calendar')}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 font-medium transition-colors',
                      view === 'calendar'
                        ? 'bg-background text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <CalendarDays className="h-3.5 w-3.5" />
                    Calendar
                  </button>
                  <button
                    type="button"
                    onClick={() => setView('list')}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 font-medium transition-colors',
                      view === 'list'
                        ? 'bg-background text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <List className="h-3.5 w-3.5" />
                    List View
                  </button>
                </div>

                <Select
                  value={String(currentYear)}
                  onValueChange={(v) => setCurrentYear(Number(v))}
                >
                  <SelectTrigger aria-label="Select year" className="h-8 w-[92px] text-xs font-semibold tabular-nums">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {yearOptions.map((y) => (
                      <SelectItem key={y} value={String(y)} className="tabular-nums">
                        {y}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </DialogHeader>

          {view === 'calendar' && (
            <div className="grid grid-cols-6 gap-1 border-b bg-muted/40 px-5 py-2 sm:grid-cols-12">
              {MONTH_SHORT.map((label, mIdx) => {
                const prefix = `${currentYear}-${pad2(mIdx + 1)}`
                const count = yearHolidays.filter(
                  (h) => h.date.startsWith(prefix) && h.isActive,
                ).length
                const isCurrent = mIdx === currentMonth
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setCurrentMonth(mIdx)}
                    className={cn(
                      'flex items-center justify-center gap-1 rounded-md px-1.5 py-1.5 text-xs font-medium transition-colors',
                      isCurrent
                        ? 'bg-foreground text-background shadow-xs'
                        : count > 0
                          ? 'border bg-background text-foreground hover:bg-muted'
                          : 'text-muted-foreground hover:bg-muted/70',
                    )}
                  >
                    <span>{label}</span>
                    {count > 0 && (
                      <span
                        className={cn(
                          'size-1.5 rounded-full',
                          isCurrent ? 'bg-rose-400' : 'bg-rose-500',
                        )}
                      />
                    )}
                  </button>
                )
              })}
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-5">
            {formError && (
              <p role="alert" className="mb-3 text-sm text-destructive">
                {formError}
              </p>
            )}

            {view === 'calendar' ? (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                <div className="rounded-xl border bg-card p-4 lg:col-span-7">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-semibold">
                        {MONTH_NAMES[currentMonth]} {currentYear}
                      </h3>
                      <Badge
                        variant="secondary"
                        className={cn(
                          'tabular-nums',
                          activeMonthCount > 0 && 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
                        )}
                      >
                        {activeMonthCount} {activeMonthCount === 1 ? 'holiday' : 'holidays'}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-8 w-8"
                        aria-label="Previous month"
                        onClick={() => stepMonth(-1)}
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-8 w-8"
                        aria-label="Next month"
                        onClick={() => stepMonth(1)}
                      >
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>

                  <div className="mb-1.5 grid grid-cols-7 gap-1 text-center text-xs font-medium">
                    {WEEKDAY_HEADERS.map((day, idx) => (
                      <div
                        key={day}
                        className={cn(
                          'py-1',
                          idx === 0 ? 'text-rose-600 dark:text-rose-400' : 'text-muted-foreground',
                        )}
                      >
                        {day}
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-7 gap-1">
                    {Array.from({ length: firstDow }).map((_, idx) => (
                      <div key={`pad-${idx}`} className="h-14 rounded-lg bg-muted/30" />
                    ))}

                    {Array.from({ length: daysInMonth }).map((_, idx) => {
                      const day = idx + 1
                      const iso = `${currentYear}-${pad2(currentMonth + 1)}-${pad2(day)}`
                      const dow = (firstDow + idx) % 7
                      const isSunday = dow === 0
                      const holiday = holidayByDate.get(iso)
                      const isSelected = selectedDate === iso

                      return (
                        <button
                          key={iso}
                          type="button"
                          onClick={() => selectDate(iso)}
                          className={cn(
                            'flex h-14 flex-col items-start justify-between rounded-lg border p-1.5 text-left transition-colors',
                            holiday && holiday.isActive
                              ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100/70 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300'
                              : holiday && !holiday.isActive
                                ? 'border-border bg-muted text-muted-foreground hover:bg-muted/80'
                                : isSunday
                                  ? 'border-border bg-background text-rose-600 hover:bg-muted/50 dark:text-rose-400'
                                  : 'border-border bg-background text-foreground hover:bg-muted/50',
                            isSelected && 'ring-2 ring-primary ring-offset-1',
                          )}
                        >
                          <div className="flex w-full items-center justify-between">
                            <span className="text-xs font-semibold tabular-nums">{day}</span>
                            {holiday && (
                              <span
                                className={cn(
                                  'size-2 rounded-full',
                                  holiday.isActive ? 'bg-rose-500' : 'bg-muted-foreground/50',
                                )}
                              />
                            )}
                          </div>
                          {holiday && (
                            <span className="w-full truncate text-[10px] leading-tight font-medium">
                              {holiday.name}
                            </span>
                          )}
                        </button>
                      )
                    })}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-2.5 text-xs text-muted-foreground">
                    <div className="flex items-center gap-3">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-2.5 rounded-sm bg-rose-500" />
                        Active National Holiday
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-2.5 rounded-sm bg-muted-foreground/40" />
                        Inactive
                      </span>
                    </div>
                    <span>Click any date to add or edit</span>
                  </div>
                </div>

                <div className="flex flex-col gap-4 lg:col-span-5">
                  <form
                    onSubmit={handleSave}
                    className="space-y-3 rounded-xl border bg-muted/20 p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                        {editingHolidayId ? 'Edit National Holiday' : 'Add National Holiday'}
                      </span>
                      {editingHolidayId && (
                        <button
                          type="button"
                          onClick={resetToNew}
                          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                        >
                          <Plus className="h-3 w-3" />
                          New date
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                      <div className="space-y-1 sm:col-span-5">
                        <Label htmlFor="holiday-date" className="text-xs">
                          Date
                        </Label>
                        <Input
                          id="holiday-date"
                          type="date"
                          required
                          value={formDate}
                          onChange={(e) => setFormDate(e.target.value)}
                          className="bg-background text-xs tabular-nums"
                        />
                      </div>
                      <div className="space-y-1 sm:col-span-7">
                        <Label htmlFor="holiday-name" className="text-xs">
                          Holiday Name
                        </Label>
                        <Input
                          id="holiday-name"
                          required
                          value={formName}
                          onChange={(e) => setFormName(e.target.value)}
                          placeholder="e.g., Hari Raya Nyepi"
                          className="bg-background"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <label
                        htmlFor="holiday-active"
                        className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium"
                      >
                        <Switch
                          id="holiday-active"
                          checked={formActive}
                          onCheckedChange={setFormActive}
                        />
                        <span>Active (count as National Holiday OT)</span>
                      </label>
                      <Button type="submit" size="sm" disabled={saving} className="gap-1.5">
                        <Save className="h-3.5 w-3.5" />
                        {saving ? 'Saving...' : 'Save'}
                      </Button>
                    </div>
                  </form>

                  <div className="flex-1 overflow-hidden rounded-xl border bg-card">
                    <div className="border-b px-4 py-2.5">
                      <span className="text-xs font-semibold text-muted-foreground">
                        Holidays in {MONTH_NAMES[currentMonth]} {currentYear}
                      </span>
                    </div>

                    {monthHolidays.length === 0 ? (
                      <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                        No holidays in this month. Click any date on the calendar to add one.
                      </div>
                    ) : (
                      <div className="max-h-[240px] divide-y overflow-y-auto">
                        {monthHolidays.map((h) => {
                          const { dayNum, dayShort } = formatDateDisplay(h.date)
                          const isSelected = selectedDate === h.date
                          return (
                            <div
                              key={h.id}
                              className={cn(
                                'flex items-center justify-between gap-2 px-4 py-2.5 transition-colors',
                                isSelected ? 'bg-primary/5' : 'hover:bg-muted/50',
                              )}
                            >
                              <button
                                type="button"
                                onClick={() => selectDate(h.date)}
                                className="flex min-w-0 flex-1 items-center gap-3 text-left"
                              >
                                <div
                                  className={cn(
                                    'flex h-9 w-9 shrink-0 flex-col items-center justify-center rounded-md border',
                                    h.isActive
                                      ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300'
                                      : 'border-border bg-muted text-muted-foreground',
                                  )}
                                >
                                  <span className="text-xs leading-none font-bold tabular-nums">
                                    {dayNum}
                                  </span>
                                  <span className="text-[9px] uppercase">{dayShort}</span>
                                </div>
                                <div className="min-w-0">
                                  <p
                                    className={cn(
                                      'truncate text-sm font-medium',
                                      !h.isActive && 'text-muted-foreground line-through',
                                    )}
                                  >
                                    {h.name}
                                  </p>
                                  <p className="text-[11px] text-muted-foreground">
                                    {h.isActive ? 'Active' : 'Inactive'}
                                  </p>
                                </div>
                              </button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={`Delete ${h.name}`}
                                onClick={() => setDeleteTarget(h)}
                              >
                                <Trash2 className="h-3.5 w-3.5 text-destructive" />
                              </Button>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[150px]">Date</TableHead>
                      <TableHead className="w-[120px]">Day</TableHead>
                      <TableHead className="min-w-[240px]">Holiday Name</TableHead>
                      <TableHead className="w-[120px] text-center">Status</TableHead>
                      <TableHead className="w-[100px] px-2 text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {yearHolidays.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">
                          No national holidays configured for {currentYear}
                        </TableCell>
                      </TableRow>
                    ) : (
                      yearHolidays.map((h) => {
                        const { dateStr, dayStr } = formatDateDisplay(h.date)
                        return (
                          <TableRow key={h.id} className={h.isActive ? undefined : 'opacity-65'}>
                            <TableCell className="font-medium tabular-nums">{dateStr}</TableCell>
                            <TableCell className="text-muted-foreground">{dayStr}</TableCell>
                            <TableCell>{h.name}</TableCell>
                            <TableCell className="text-center">
                              <button
                                type="button"
                                disabled={togglingId === h.id}
                                onClick={() => handleToggleActive(h)}
                                className="inline-flex items-center gap-1.5 text-sm font-medium disabled:opacity-50"
                              >
                                <span
                                  className={cn(
                                    'size-2 rounded-full',
                                    h.isActive ? 'bg-emerald-500' : 'bg-muted-foreground/40',
                                  )}
                                />
                                <span
                                  className={
                                    h.isActive
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-muted-foreground'
                                  }
                                >
                                  {h.isActive ? 'Active' : 'Inactive'}
                                </span>
                              </button>
                            </TableCell>
                            <TableCell className="space-x-1 px-2 text-right">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={`Edit ${h.name} on calendar`}
                                onClick={() => {
                                  const [y, m] = h.date.split('-').map(Number)
                                  setCurrentYear(y)
                                  setCurrentMonth(m - 1)
                                  selectDate(h.date)
                                  setView('calendar')
                                }}
                              >
                                <Edit2 className="h-4 w-4" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={`Delete ${h.name}`}
                                onClick={() => setDeleteTarget(h)}
                              >
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            </TableCell>
                          </TableRow>
                        )
                      })
                    )}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(nextOpen) => !nextOpen && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete National Holiday</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget &&
                `Remove "${deleteTarget.name}" (${formatDateDisplay(deleteTarget.date).dateStr}) from national holidays?`}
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
    </>
  )
}
