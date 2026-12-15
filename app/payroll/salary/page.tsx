export const dynamic = 'force-dynamic'

import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import { getManageSalaryPreload } from '@/lib/payroll-preload'
import { ManageSalaryClient } from '@/components/payroll/salary/manage-salary-client'

export default async function ManageSalaryPage() {
  const user = await getCurrentUser()
  if (!user) redirect('/')
  if (!canManagePayroll(user.role)) {
    return (
      <div role="alert" className="rounded-lg border border-destructive/40 p-6 text-sm text-destructive">
        Forbidden
      </div>
    )
  }

  const preload = await getManageSalaryPreload()

  return (
    <ManageSalaryClient
      initialPositionData={preload.positionData}
      initialBaseData={preload.baseData}
      initialEarningsData={preload.earningsData}
    />
  )
}
