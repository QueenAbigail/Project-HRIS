'use client'

import { useMemo, useState } from 'react'
import { DashboardSiteOption, PayrollHeader } from './payroll-header'
import { PayrollDashboardStatsData, PayrollStats } from './payroll-stats'
import {
  DashboardActivityItem,
  PayrollOperationsOverview,
  SiteReadinessItem,
} from './payroll-operations-overview'

interface MonthlyPayrollBundle {
  netChangeLabel: string
  sites: (SiteReadinessItem & {
    grossPayroll: number
    overtimeCost: number
    overtimeHours: number
    deductionsTotal: number
    alphaEmployees: number
  })[]
  activities: DashboardActivityItem[]
}

const siteOptions: DashboardSiteOption[] = [
  { siteId: 'S1', siteName: 'PPLI - Nambo' },
  { siteId: 'S2', siteName: 'HM Sampoerna - Sukorejo' },
  { siteId: 'S3', siteName: 'Astra - Sunter' },
]

const monthlyBundles: Record<string, MonthlyPayrollBundle> = {
  'march-2026': {
    netChangeLabel: '+2.8% vs Feb',
    sites: [
      {
        siteId: 'S2',
        siteName: 'HM Sampoerna - Sukorejo',
        employees: 15,
        cutoffLabel: 'Cut-off tgl 25',
        daysToCutoff: 2,
        issuesCount: 2,
        grossPayroll: 185000000,
        overtimeCost: 22400000,
        overtimeHours: 368,
        deductionsTotal: 42000000,
        alphaEmployees: 2,
        netPayroll: 143000000,
        status: 'near_cutoff',
        payslipNote: 'Menunggu finalize',
      },
      {
        siteId: 'S3',
        siteName: 'Astra - Sunter',
        employees: 12,
        cutoffLabel: 'Cut-off akhir bulan',
        daysToCutoff: 8,
        issuesCount: 1,
        grossPayroll: 112890000,
        overtimeCost: 13850000,
        overtimeHours: 224,
        deductionsTotal: 28000000,
        alphaEmployees: 1,
        netPayroll: 84890000,
        status: 'draft',
        payslipNote: 'Menunggu finalize',
      },
      {
        siteId: 'S1',
        siteName: 'PPLI - Nambo',
        employees: 18,
        cutoffLabel: 'Cut-off tgl 20',
        daysToCutoff: null,
        issuesCount: 0,
        grossPayroll: 245000000,
        overtimeCost: 28900000,
        overtimeHours: 462,
        deductionsTotal: 55000000,
        alphaEmployees: 0,
        netPayroll: 190000000,
        status: 'finalized',
        payslipNote: 'Payslip siap kirim',
      },
    ],
    activities: [
      {
        id: 'act-1',
        siteId: 'S3',
        siteName: 'Astra - Sunter',
        timestamp: '27 Mar, 10:18',
        actorName: 'Adi Candra',
        actionLabel: 'Add Adjustment',
        category: 'adjustment',
        target: 'Dedi Kurniawan',
        detail: 'Tambah Bonus Rp 400.000 (Apresiasi Kepatuhan Patroli).',
      },
      {
        id: 'act-2',
        siteId: 'S3',
        siteName: 'Astra - Sunter',
        timestamp: '27 Mar, 10:02',
        actorName: 'Adi Candra',
        actionLabel: 'Edit Karyawan',
        category: 'edit',
        target: 'Siti Aminah',
        detail: 'Ubah Hari Hadir 18 -> 22, BKO OT 0 -> 6 jam.',
      },
      {
        id: 'act-3',
        siteId: 'S2',
        siteName: 'HM Sampoerna - Sukorejo',
        timestamp: '26 Mar, 16:40',
        actorName: 'Rina Marlina',
        actionLabel: 'Import Excel',
        category: 'edit',
        target: '3 Karyawan',
        detail: 'Upload rekap lembur & kehadiran, skip 1 karyawan yang sudah diedit manual.',
      },
      {
        id: 'act-4',
        siteId: 'S1',
        siteName: 'PPLI - Nambo',
        timestamp: '21 Mar, 14:15',
        actorName: 'Adi Candra',
        actionLabel: 'Finalize & Lock',
        category: 'cutoff_lock',
        target: 'Periode Mar 2026',
        detail: 'Payroll dikunci permanen dan snapshot diterbitkan ke Manage Payslip.',
      },
      {
        id: 'act-5',
        siteId: 'S1',
        siteName: 'PPLI - Nambo',
        timestamp: '21 Mar, 14:22',
        actorName: 'Rina Marlina',
        actionLabel: 'Kirim Payslip',
        category: 'payslip',
        target: '18 Karyawan',
        detail: '18 payslip selesai digenerate dan siap didistribusikan via email.',
      },
      {
        id: 'act-6',
        siteId: 'S2',
        siteName: 'HM Sampoerna - Sukorejo',
        timestamp: '20 Mar, 09:30',
        actorName: 'Adi Candra',
        actionLabel: 'Set Cut-Off',
        category: 'cutoff_lock',
        target: 'Aturan Site',
        detail: 'Default hari kerja efektif dikonfirmasi 22 hari (cut-off tanggal 25).',
      },
    ],
  },
  'february-2026': {
    netChangeLabel: '+1.4% vs Jan',
    sites: [
      {
        siteId: 'S1',
        siteName: 'PPLI - Nambo',
        employees: 18,
        cutoffLabel: 'Cut-off tgl 20',
        daysToCutoff: null,
        issuesCount: 0,
        grossPayroll: 238000000,
        overtimeCost: 26100000,
        overtimeHours: 420,
        deductionsTotal: 52000000,
        alphaEmployees: 1,
        netPayroll: 186000000,
        status: 'finalized',
        payslipNote: '18/18 terkirim',
      },
      {
        siteId: 'S2',
        siteName: 'HM Sampoerna - Sukorejo',
        employees: 15,
        cutoffLabel: 'Cut-off tgl 25',
        daysToCutoff: null,
        issuesCount: 0,
        grossPayroll: 179500000,
        overtimeCost: 20500000,
        overtimeHours: 334,
        deductionsTotal: 40500000,
        alphaEmployees: 0,
        netPayroll: 139000000,
        status: 'finalized',
        payslipNote: '15/15 terkirim',
      },
      {
        siteId: 'S3',
        siteName: 'Astra - Sunter',
        employees: 12,
        cutoffLabel: 'Cut-off akhir bulan',
        daysToCutoff: null,
        issuesCount: 0,
        grossPayroll: 110500000,
        overtimeCost: 13400000,
        overtimeHours: 215,
        deductionsTotal: 26500000,
        alphaEmployees: 0,
        netPayroll: 84000000,
        status: 'finalized',
        payslipNote: '12/12 terkirim',
      },
    ],
    activities: [
      {
        id: 'feb-1',
        siteId: 'S3',
        siteName: 'Astra - Sunter',
        timestamp: '28 Feb, 17:05',
        actorName: 'Adi Candra',
        actionLabel: 'Finalize & Lock',
        category: 'cutoff_lock',
        target: 'Periode Feb 2026',
        detail: 'Seluruh payroll Astra - Sunter selesai dikunci.',
      },
      {
        id: 'feb-2',
        siteId: 'S2',
        siteName: 'HM Sampoerna - Sukorejo',
        timestamp: '25 Feb, 16:20',
        actorName: 'Rina Marlina',
        actionLabel: 'Kirim Payslip',
        category: 'payslip',
        target: '15 Karyawan',
        detail: 'Semua slip gaji Februari terkirim via email.',
      },
    ],
  },
  'january-2026': {
    netChangeLabel: '-2.1% vs Des',
    sites: [
      {
        siteId: 'S1',
        siteName: 'PPLI - Nambo',
        employees: 18,
        cutoffLabel: 'Cut-off tgl 20',
        daysToCutoff: null,
        issuesCount: 0,
        grossPayroll: 235000000,
        overtimeCost: 24800000,
        overtimeHours: 398,
        deductionsTotal: 51000000,
        alphaEmployees: 0,
        netPayroll: 184000000,
        status: 'finalized',
        payslipNote: '18/18 terkirim',
      },
      {
        siteId: 'S2',
        siteName: 'HM Sampoerna - Sukorejo',
        employees: 15,
        cutoffLabel: 'Cut-off tgl 25',
        daysToCutoff: null,
        issuesCount: 0,
        grossPayroll: 177000000,
        overtimeCost: 19900000,
        overtimeHours: 320,
        deductionsTotal: 39000000,
        alphaEmployees: 1,
        netPayroll: 138000000,
        status: 'finalized',
        payslipNote: '15/15 terkirim',
      },
      {
        siteId: 'S3',
        siteName: 'Astra - Sunter',
        employees: 12,
        cutoffLabel: 'Cut-off akhir bulan',
        daysToCutoff: null,
        issuesCount: 0,
        grossPayroll: 109000000,
        overtimeCost: 12900000,
        overtimeHours: 204,
        deductionsTotal: 25000000,
        alphaEmployees: 0,
        netPayroll: 84000000,
        status: 'finalized',
        payslipNote: '12/12 terkirim',
      },
    ],
    activities: [
      {
        id: 'jan-1',
        siteId: 'S1',
        siteName: 'PPLI - Nambo',
        timestamp: '21 Jan, 15:10',
        actorName: 'Adi Candra',
        actionLabel: 'Finalize & Lock',
        category: 'cutoff_lock',
        target: 'Periode Jan 2026',
        detail: 'Tutup buku Januari selesai tanpa kendala.',
      },
    ],
  },
}

export function PayrollDashboard() {
  const [selectedMonth, setSelectedMonth] = useState<string>('march-2026')
  const [selectedSite, setSelectedSite] = useState<string>('all')

  const bundle = monthlyBundles[selectedMonth] ?? monthlyBundles['march-2026']

  const filteredSites = useMemo(() => {
    if (selectedSite === 'all') return bundle.sites
    return bundle.sites.filter((s) => s.siteId === selectedSite)
  }, [bundle.sites, selectedSite])

  const filteredActivities = useMemo(() => {
    if (selectedSite === 'all') return bundle.activities
    return bundle.activities.filter((a) => a.siteId === selectedSite)
  }, [bundle.activities, selectedSite])

  const statsData: PayrollDashboardStatsData = useMemo(() => {
    return filteredSites.reduce<PayrollDashboardStatsData>(
      (acc, site) => ({
        netPayroll: acc.netPayroll + site.netPayroll,
        grossPayroll: acc.grossPayroll + site.grossPayroll,
        netChangeLabel: bundle.netChangeLabel,
        overtimeCost: acc.overtimeCost + site.overtimeCost,
        overtimeHours: acc.overtimeHours + site.overtimeHours,
        deductionsTotal: acc.deductionsTotal + site.deductionsTotal,
        alphaEmployees: acc.alphaEmployees + site.alphaEmployees,
        finalizedSites: acc.finalizedSites + (site.status === 'finalized' ? 1 : 0),
        totalSites: acc.totalSites + 1,
        totalEmployees: acc.totalEmployees + site.employees,
        nearCutoffCount: acc.nearCutoffCount + (site.status === 'near_cutoff' ? 1 : 0),
      }),
      {
        netPayroll: 0,
        grossPayroll: 0,
        netChangeLabel: bundle.netChangeLabel,
        overtimeCost: 0,
        overtimeHours: 0,
        deductionsTotal: 0,
        alphaEmployees: 0,
        finalizedSites: 0,
        totalSites: 0,
        totalEmployees: 0,
        nearCutoffCount: 0,
      }
    )
  }, [filteredSites, bundle.netChangeLabel])

  return (
    <div className="space-y-4">
      <PayrollHeader
        selectedMonth={selectedMonth}
        onMonthChange={setSelectedMonth}
        selectedSite={selectedSite}
        onSiteChange={setSelectedSite}
        sites={siteOptions}
      />
      <PayrollStats data={statsData} />
      <PayrollOperationsOverview readiness={filteredSites} activities={filteredActivities} />
    </div>
  )
}
