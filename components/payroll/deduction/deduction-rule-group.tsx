'use client'

import { Briefcase, Edit2, HeartPulse, Plus, Receipt, Shield, SlidersHorizontal, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { type DeductionRule, type DeductionType, deductionTypeGroups } from './types'

const GROUP_ICONS: Record<DeductionType, typeof Receipt> = {
  tax: Receipt,
  insurance: Shield,
  health: HeartPulse,
  pension: Briefcase,
  special: SlidersHorizontal,
}

function formatValue(rule: DeductionRule) {
  return rule.deductionType === 'percentage'
    ? `${rule.value}%`
    : `Rp ${rule.value.toLocaleString('id-ID')}`
}

interface DeductionRuleGroupProps {
  group: (typeof deductionTypeGroups)[number]
  rules: DeductionRule[]
  onAdd: (type: DeductionType) => void
  onEdit: (rule: DeductionRule) => void
  onDeactivate: (rule: DeductionRule) => void
}

export function DeductionRuleGroup({
  group,
  rules,
  onAdd,
  onEdit,
  onDeactivate,
}: DeductionRuleGroupProps) {
  const Icon = GROUP_ICONS[group.id]

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Icon className="h-5 w-5 shrink-0 text-muted-foreground" />
            <div>
              <CardTitle>{group.name}</CardTitle>
              <CardDescription>{group.description}</CardDescription>
            </div>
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
                <TableHead className="min-w-[200px]">Deduction Name</TableHead>
                <TableHead className="min-w-[140px]">Calculation</TableHead>
                <TableHead className="min-w-[130px] text-right">Value</TableHead>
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
                    <TableCell className="text-sm text-muted-foreground">
                      {rule.deductionType === 'percentage' ? 'Percentage' : 'Fixed Amount'}
                    </TableCell>
                    <TableCell className="text-right text-sm font-medium tabular-nums">
                      {formatValue(rule)}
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
