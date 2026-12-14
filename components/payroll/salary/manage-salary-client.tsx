'use client'

import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { BaseSalaryTab } from '@/components/payroll/salary/base-salary-tab'
import { EarningsTab } from '@/components/payroll/salary/earnings-tab'
import { PositionSalaryTab } from '@/components/payroll/salary/position-salary-tab'
import type {
  MasterEarningsResponse,
  PositionSalaryResponse,
  SalaryBaseResponse,
} from '@/components/payroll/salary/types'

const TABS = [
  { id: 'position', label: 'Position Salary' },
  { id: 'base', label: 'Manage Base Salary' },
  { id: 'earnings', label: 'Earnings' },
] as const

export function ManageSalaryClient({
  initialPositionData,
  initialBaseData,
  initialEarningsData,
}: {
  initialPositionData?: PositionSalaryResponse
  initialBaseData?: SalaryBaseResponse
  initialEarningsData?: MasterEarningsResponse
}) {
  const [view, setView] = useState<(typeof TABS)[number]['id']>('position')
  const [addEarningOpen, setAddEarningOpen] = useState(false)

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Manage Salary</h1>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex w-fit overflow-hidden rounded-lg border border-border bg-background shadow-sm" role="tablist">
          {TABS.map((tab, index) => (
            <div key={tab.id} className="flex">
              {index > 0 && <div className="w-px bg-border" />}
              <button
                role="tab"
                aria-selected={view === tab.id}
                onClick={() => setView(tab.id)}
                className={`px-6 py-2.5 text-sm font-medium transition-all ${
                  view === tab.id
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted/20 text-muted-foreground hover:text-foreground'
                }`}
              >
                {tab.label}
              </button>
            </div>
          ))}
        </div>

        {view === 'earnings' && (
          <Button onClick={() => setAddEarningOpen(true)} className="gap-2">
            <Plus className="h-4 w-4" />
            Add Earning Rule
          </Button>
        )}
      </div>

      {view === 'position' && <PositionSalaryTab initialData={initialPositionData} />}
      {view === 'base' && <BaseSalaryTab initialData={initialBaseData} />}
      {view === 'earnings' && (
        <EarningsTab
          initialData={initialEarningsData}
          externalCreateOpen={addEarningOpen}
          onExternalCreateOpenChange={setAddEarningOpen}
        />
      )}
    </div>
  )
}
