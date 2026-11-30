'use client'

import { Card, CardContent } from '@/components/ui/card'
import { Wallet, Clock, ReceiptText, CheckCircle2 } from 'lucide-react'
import { formatCurrency } from '@/lib/currency'

export interface PayrollDashboardStatsData {
  netPayroll: number
  grossPayroll: number
  netChangeLabel: string
  overtimeCost: number
  overtimeHours: number
  deductionsTotal: number
  alphaEmployees: number
  finalizedSites: number
  totalSites: number
  totalEmployees: number
  nearCutoffCount: number
}

export function PayrollStats({ data }: { data: PayrollDashboardStatsData }) {
  const cards = [
    {
      title: 'Total Net Payroll',
      value: formatCurrency(data.netPayroll),
      badge: data.netChangeLabel,
      badgeTone: 'text-emerald-700 bg-emerald-50 border-emerald-200',
      icon: Wallet,
      sub: `Gross ${formatCurrency(data.grossPayroll)}`,
    },
    {
      title: 'Total Overtime',
      value: formatCurrency(data.overtimeCost),
      badge: `${data.overtimeHours} jam`,
      badgeTone: 'text-sky-700 bg-sky-50 border-sky-200',
      icon: Clock,
      sub: 'Fixed, Holiday & BKO OT',
    },
    {
      title: 'Total Deductions',
      value: formatCurrency(data.deductionsTotal),
      badge: data.alphaEmployees > 0 ? `${data.alphaEmployees} Alpha` : 'Nihil Alpha',
      badgeTone:
        data.alphaEmployees > 0
          ? 'text-red-700 bg-red-50 border-red-200'
          : 'text-muted-foreground bg-muted border-border',
      icon: ReceiptText,
      sub: 'Potongan tetap & penalty',
    },
    {
      title: 'Progres Site',
      value: `${data.finalizedSites} / ${data.totalSites} Finalized`,
      badge:
        data.nearCutoffCount > 0
          ? `${data.nearCutoffCount} dekat cut-off`
          : data.finalizedSites === data.totalSites
            ? 'Semua beres'
            : 'Sesuai jadwal',
      badgeTone:
        data.nearCutoffCount > 0
          ? 'text-amber-800 bg-amber-50 border-amber-200'
          : 'text-emerald-700 bg-emerald-50 border-emerald-200',
      icon: CheckCircle2,
      sub: `${data.totalEmployees} karyawan aktif`,
    },
  ]

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((card) => (
        <Card key={card.title} className="border-border bg-card">
          <CardContent className="p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <card.icon className="size-3.5 text-primary" aria-hidden="true" />
                <span>{card.title}</span>
              </div>
              <span
                className={`rounded-full border px-2 py-0.5 text-[11px] font-medium tabular-nums ${card.badgeTone}`}
              >
                {card.badge}
              </span>
            </div>
            <p className="mt-2 text-xl font-bold tracking-tight tabular-nums">{card.value}</p>
            <p className="mt-0.5 truncate text-xs text-muted-foreground tabular-nums">{card.sub}</p>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
