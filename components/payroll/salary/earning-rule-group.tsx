'use client'

import { CalendarCheck, CalendarClock, Clock, Edit2, Plus, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { EARNING_UNIT_LABELS } from '@/lib/payroll-earnings'
import { formatRupiah, type EarningCalculationType, type MasterEarningRule } from './types'

const groupIconMap: Record<EarningCalculationType, typeof CalendarClock> = {
  fixed_monthly: CalendarClock,
  per_attendance_day: CalendarCheck,
  per_shift: Clock,
}

export function EarningRuleGroup({
  group,
  rules,
  onAdd,
  onEdit,
  onDeactivate,
}: {
  group: { id: EarningCalculationType; name: string }
  rules: MasterEarningRule[]
  onAdd: (calculationType: EarningCalculationType) => void
  onEdit: (rule: MasterEarningRule) => void
  onDeactivate: (rule: MasterEarningRule) => void
}) {
  const Icon = groupIconMap[group.id]

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Icon className="h-5 w-5 text-muted-foreground" />
            <CardTitle>{group.name}</CardTitle>
          </div>
          <Badge variant="secondary" className="tabular-nums">
            {rules.length} {rules.length === 1 ? 'Rule' : 'Rules'}
          </Badge>
        </div>
      </CardHeader>

      <CardContent>
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-[220px]">Earning Name</TableHead>
                <TableHead className="min-w-[160px] text-right">Amount</TableHead>
                <TableHead className="min-w-[120px] text-center">Tax</TableHead>
                <TableHead className="min-w-[110px] text-center">Status</TableHead>
                <TableHead className="w-[96px] px-2 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rules.map((rule) => {
                const isActive = rule.status === 'active'
                return (
                  <TableRow key={rule.id} className={isActive ? undefined : 'opacity-70'}>
                    <TableCell className="font-medium">{rule.name}</TableCell>
                    <TableCell className="text-right text-sm font-medium tabular-nums">
                      {formatRupiah(rule.amount)}{' '}
                      <span className="text-xs font-normal text-muted-foreground">
                        {EARNING_UNIT_LABELS[rule.calculationType]}
                      </span>
                    </TableCell>
                    <TableCell className="text-center text-sm text-muted-foreground">
                      {rule.isTaxable ? 'Taxable' : 'Non-Taxable'}
                    </TableCell>
                    <TableCell className="text-center">
                      <span className="inline-flex items-center gap-1.5 text-sm font-medium">
                        <span
                          className={`size-2 rounded-full ${
                            isActive ? 'bg-emerald-500' : 'bg-muted-foreground/40'
                          }`}
                        />
                        <span
                          className={
                            isActive
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-muted-foreground'
                          }
                        >
                          {isActive ? 'Active' : 'Inactive'}
                        </span>
                      </span>
                    </TableCell>
                    <TableCell className="space-x-1 px-2 text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Edit ${rule.name}`}
                        onClick={() => onEdit(rule)}
                      >
                        <Edit2 className="h-4 w-4" />
                      </Button>
                      {isActive && (
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Deactivate ${rule.name}`}
                          onClick={() => onDeactivate(rule)}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>

          <button
            type="button"
            onClick={() => onAdd(group.id)}
            className="flex w-full items-center gap-2 border-t px-4 py-3 text-left text-sm font-medium text-foreground transition-colors hover:bg-muted/50"
          >
            <Plus className="h-4 w-4 text-muted-foreground" />
            Add another rule
          </button>
        </div>
      </CardContent>
    </Card>
  )
}
