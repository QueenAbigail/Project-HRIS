'use client'

import { CalendarDays, Clock, Edit2, Plus, Trash2, UserCheck } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ordinalHour } from '@/lib/overtime-rules'
import type { OvertimeRule, OvertimeType, overtimeTypeGroups } from './types'

const GROUP_ICONS: Record<OvertimeType, typeof Clock> = {
  overtime_weekly: Clock,
  regular_backup: UserCheck,
  national_holiday: CalendarDays,
}

interface OvertimeRuleGroupProps {
  group: (typeof overtimeTypeGroups)[number]
  rules: OvertimeRule[]
  onAdd: (type: OvertimeType) => void
  onEdit: (rule: OvertimeRule) => void
  onDelete: (rule: OvertimeRule) => void
}

export function OvertimeRuleGroup({
  group,
  rules,
  onAdd,
  onEdit,
  onDelete,
}: OvertimeRuleGroupProps) {
  const Icon = GROUP_ICONS[group.id]

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Icon className="h-5 w-5 shrink-0 text-muted-foreground" />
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
                <TableHead className="w-[100px]">Hour</TableHead>
                <TableHead className="w-[120px]">Multiplier</TableHead>
                <TableHead className="min-w-[200px]">Description</TableHead>
                <TableHead className="min-w-[110px] text-center">Status</TableHead>
                <TableHead className="w-[96px] px-2 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rules.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-6 text-center text-sm text-muted-foreground">
                    No multiplier rules configured yet
                  </TableCell>
                </TableRow>
              ) : (
                rules.map((rule) => {
                  const isActive = rule.status === 'active'
                  return (
                    <TableRow key={rule.id} className={isActive ? undefined : 'opacity-70'}>
                      <TableCell className="font-medium tabular-nums">
                        {ordinalHour(rule.hour)}
                      </TableCell>
                      <TableCell className="font-semibold tabular-nums">
                        {rule.multiplier}x
                      </TableCell>
                      <TableCell className="text-muted-foreground">{rule.description}</TableCell>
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
                          variant="ghost"
                          size="sm"
                          aria-label={`Edit ${group.name} ${ordinalHour(rule.hour)} hour`}
                          onClick={() => onEdit(rule)}
                        >
                          <Edit2 className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Delete ${group.name} ${ordinalHour(rule.hour)} hour`}
                          onClick={() => onDelete(rule)}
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
