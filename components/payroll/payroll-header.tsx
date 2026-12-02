'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { TrendingUp } from 'lucide-react'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer'
import { PayrollChart } from './payroll-chart'

export interface DashboardSiteOption {
  siteId: string
  siteName: string
}

interface PayrollHeaderProps {
  selectedMonth?: string
  onMonthChange?: (month: string) => void
  selectedSite?: string
  onSiteChange?: (siteId: string) => void
  sites?: DashboardSiteOption[]
}

export function PayrollHeader({
  selectedMonth = 'march-2026',
  onMonthChange,
  selectedSite = 'all',
  onSiteChange,
  sites = [],
}: PayrollHeaderProps) {
  const [openTrendDrawer, setOpenTrendDrawer] = useState(false)

  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-bold tracking-tight">Payroll Dashboard</h1>

        <div className="flex flex-wrap items-center gap-2">
          <Select value={selectedMonth} onValueChange={onMonthChange}>
            <SelectTrigger className="h-9 w-full sm:w-40" aria-label="Pilih periode payroll">
              <SelectValue placeholder="Pilih periode" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="march-2026">March 2026</SelectItem>
              <SelectItem value="february-2026">February 2026</SelectItem>
              <SelectItem value="january-2026">January 2026</SelectItem>
            </SelectContent>
          </Select>

          <Select value={selectedSite} onValueChange={onSiteChange}>
            <SelectTrigger className="h-9 w-full sm:w-48" aria-label="Filter site">
              <SelectValue placeholder="All Sites" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Sites</SelectItem>
              {sites.map((site) => (
                <SelectItem key={site.siteId} value={site.siteId}>
                  {site.siteName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setOpenTrendDrawer(true)}
            className="h-9 w-full sm:w-auto"
          >
            <TrendingUp className="mr-1.5 size-4" />
            Payroll Trend
          </Button>
        </div>
      </div>

      <Drawer open={openTrendDrawer} onOpenChange={setOpenTrendDrawer}>
        <DrawerContent className="flex max-h-[calc(100vh-1rem)] flex-col overflow-hidden">
          <DrawerHeader>
            <DrawerTitle>Payroll Trend</DrawerTitle>
            <DrawerDescription>
              Monthly payroll expenses and trends over the last 6 months
            </DrawerDescription>
          </DrawerHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-5 sm:px-6 sm:pb-6">
            <PayrollChart />
          </div>
        </DrawerContent>
      </Drawer>
    </>
  )
}
