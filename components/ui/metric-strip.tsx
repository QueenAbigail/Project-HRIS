'use client'

import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

export type MetricStripTone = 'default' | 'success' | 'warning' | 'danger'

export interface MetricStripItem {
  label: string
  value: string | number
  sub?: string
  icon?: LucideIcon
  tone?: MetricStripTone
}

const toneClasses: Record<MetricStripTone, string> = {
  default: 'text-muted-foreground',
  success: 'font-medium text-emerald-700',
  warning: 'font-medium text-amber-700',
  danger: 'font-medium text-red-600',
}

const gridColsByCount: Record<number, string> = {
  1: 'lg:grid-cols-1',
  2: 'sm:grid-cols-2',
  3: 'sm:grid-cols-3',
  4: 'sm:grid-cols-2 lg:grid-cols-4',
  5: 'sm:grid-cols-2 lg:grid-cols-5',
}

interface MetricStripProps {
  items: MetricStripItem[]
  className?: string
}

export function MetricStrip({ items, className }: MetricStripProps) {
  const colsClass = gridColsByCount[items.length] ?? 'sm:grid-cols-2 lg:grid-cols-4'

  return (
    <div
      className={cn(
        'grid divide-y rounded-xl border bg-card sm:divide-x sm:divide-y-0',
        colsClass,
        className
      )}
    >
      {items.map((item) => {
        const Icon = item.icon
        const toneClass = toneClasses[item.tone ?? 'default']

        return (
          <div key={item.label} className="min-w-0 px-4 py-3">
            <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              {Icon && <Icon className="size-3.5 shrink-0 text-primary" aria-hidden="true" />}
              <span className="truncate">{item.label}</span>
            </div>
            <p className="mt-1 truncate text-lg font-bold tracking-tight tabular-nums">
              {item.value}
            </p>
            {item.sub && (
              <p className={cn('mt-0.5 truncate text-xs tabular-nums', toneClass)}>
                {item.sub}
              </p>
            )}
          </div>
        )
      })}
    </div>
  )
}
