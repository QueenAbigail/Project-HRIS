'use client'

import { Wallet, Clock, ReceiptText, CheckCircle2 } from 'lucide-react'
import { formatCurrency } from '@/lib/currency'

export interface PayrollDashboardStatsData {
  netPayroll: number
  grossPayroll: number
  netChangeLabel?: string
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
  const items = [
    {
      title: 'Total Net Payroll',
      value: formatCurrency(data.netPayroll),
      sub: `Gross ${formatCurrency(data.grossPayroll)}`,
      icon: Wallet,
      subClass: 'text-muted-foreground',
    },
    {
      title: 'Total Overtime',
      value: formatCurrency(data.overtimeCost),
      sub: `${data.overtimeHours.toLocaleString('id-ID')} jam · Fixed, Holiday & BKO`,
      icon: Clock,
      subClass: 'text-muted-foreground',
    },
    {
      title: 'Total Deductions',
      value: formatCurrency(data.deductionsTotal),
      sub:
        data.alphaEmployees > 0
          ? `Potongan tetap & ${data.alphaEmployees} karyawan Alpha`
          : 'Potongan tetap (nihil Alpha)',
      icon: ReceiptText,
      subClass: data.alphaEmployees > 0 ? 'text-red-600' : 'text-muted-foreground',
    },
    {
      title: 'Progres Site',
      value: `${data.finalizedSites} / ${data.totalSites} Finalized`,
      sub:
        data.nearCutoffCount > 0
          ? `${data.totalEmployees} karyawan · ${data.nearCutoffCount} dekat cut-off`
          : `${data.totalEmployees} karyawan aktif`,
      icon: CheckCircle2,
      subClass: data.nearCutoffCount > 0 ? 'text-amber-700 font-medium' : 'text-muted-foreground',
    },
  ]

  return (
    <div className="grid divide-y rounded-xl border bg-card sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
      {items.map((item) => (
        <div key={item.title} className="px-4 py-3">
          <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <item.icon className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate">{item.title}</span>
          </div>
          <p className="mt-1 text-lg font-bold tracking-tight tabular-nums">{item.value}</p>
          <p className={`mt-0.5 truncate text-xs tabular-nums ${item.subClass}`}>{item.sub}</p>
        </div>
      ))}
    </div>
  )
}
