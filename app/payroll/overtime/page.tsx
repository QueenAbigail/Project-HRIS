export const dynamic = 'force-dynamic'

import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import { getNationalHolidaysData, getOvertimeRulesData } from '@/lib/payroll-preload'
import { ManageOvertimeClient } from '@/components/payroll/overtime/manage-overtime-client'

export default async function ManageOvertimePage() {
  const user = await getCurrentUser()
  if (!user) redirect('/')
  if (!canManagePayroll(user.role)) {
    return (
      <div role="alert" className="rounded-lg border border-destructive/40 p-6 text-sm text-destructive">
        Forbidden
      </div>
    )
  }

  const [initialRulesData, initialHolidaysData] = await Promise.all([
    getOvertimeRulesData(),
    getNationalHolidaysData(),
  ])

  return (
    <ManageOvertimeClient
      initialRulesData={initialRulesData}
      initialHolidaysData={initialHolidaysData}
    />
  )
}
