'use client'

import { Wallet, Clock, ReceiptText, CheckCircle2 } from 'lucide-react'
import { MetricStrip, type MetricStripItem } from '@/components/ui/metric-strip'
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
  const items: MetricStripItem[] = [
    {
      label: 'Total Net Payroll',
      value: formatCurrency(data.netPayroll),
      sub: `Gross ${formatCurrency(data.grossPayroll)}`,
      icon: Wallet,
      tone: 'default',
    },
    {
      label: 'Total Overtime',
      value: formatCurrency(data.overtimeCost),
      sub: `${data.overtimeHours.toLocaleString('id-ID')} jam · Fixed, Holiday & BKO`,
      icon: Clock,
      tone: 'default',
    },
    {
      label: 'Total Deductions',
      value: formatCurrency(data.deductionsTotal),
      sub:
        data.alphaEmployees > 0
          ? `Potongan tetap & ${data.alphaEmployees} karyawan Alpha`
          : 'Potongan tetap (nihil Alpha)',
      icon: ReceiptText,
      tone: data.alphaEmployees > 0 ? 'danger' : 'default',
    },
    {
      label: 'Progres Site',
      value: `${data.finalizedSites} / ${data.totalSites} Finalized`,
      sub:
        data.nearCutoffCount > 0
          ? `${data.totalEmployees} karyawan · ${data.nearCutoffCount} dekat cut-off`
          : `${data.totalEmployees} karyawan aktif`,
      icon: CheckCircle2,
      tone: data.nearCutoffCount > 0 ? 'warning' : 'default',
    },
  ]

  return <MetricStrip items={items} />
}
