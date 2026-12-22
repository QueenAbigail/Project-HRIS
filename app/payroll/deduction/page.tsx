export const dynamic = 'force-dynamic'

import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import { getDeductionRulesData } from '@/lib/payroll-preload'
import { ManageDeductionClient } from '@/components/payroll/deduction/manage-deduction-client'

export default async function ManageDeductionPage() {
  const user = await getCurrentUser()
  if (!user) redirect('/')
  if (!canManagePayroll(user.role)) {
    return (
      <div role="alert" className="rounded-lg border border-destructive/40 p-6 text-sm text-destructive">
        Forbidden
      </div>
    )
  }

  const initialData = await getDeductionRulesData()

  return <ManageDeductionClient initialData={initialData} />
}
