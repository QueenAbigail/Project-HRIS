import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import { firstOfMonth, todayInJakarta, toDbDate } from '@/lib/salary-base'
import {
  payrollEarningInputSchema,
  serializeMasterEarning,
} from '@/lib/payroll-earnings'
import { getPayrollEarningsData } from '@/lib/payroll-preload'

async function access() {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return canManagePayroll(user.role) ? null : NextResponse.json({ error: 'Forbidden' }, { status: 403 })
}

export async function GET() {
  const denied = await access()
  if (denied) return denied

  try {
    return NextResponse.json(await getPayrollEarningsData())
  } catch (error) {
    console.error('[v0] Failed to fetch payroll earning rules:', error)
    return NextResponse.json({ error: 'Failed to fetch payroll earning rules' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const denied = await access()
  if (denied) return denied

  const parsed = payrollEarningInputSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 })
  }

  const { name, calculationType, amount, isTaxable, status } = parsed.data

  try {
    const today = todayInJakarta()
    const effectiveFrom = toDbDate(firstOfMonth(today, 0))
    const effectiveTo = status === 'inactive' ? toDbDate(today) : null

    const created = await prisma.$transaction(
      async (tx) => {
        const existing = await tx.payrollEarning.findMany({
          select: { id: true, name: true },
        })

        const normalized = name.toLowerCase()
        if (existing.some((row) => row.name.trim().toLowerCase() === normalized)) {
          return null
        }

        return tx.payrollEarning.create({
          data: {
            companyId: null,
            siteId: null,
            positionId: null,
            name,
            calculationType,
            amount,
            isTaxable,
            effectiveFrom,
            effectiveTo,
            status,
          },
        })
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    )

    if (!created) {
      return NextResponse.json(
        { error: 'An earning rule with this name already exists.' },
        { status: 409 },
      )
    }

    return NextResponse.json(serializeMasterEarning(created), { status: 201 })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return NextResponse.json(
        { error: 'An earning rule with this name already exists.' },
        { status: 409 },
      )
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
      return NextResponse.json(
        { error: 'Terjadi konflik pembaruan bersamaan. Silakan coba lagi.' },
        { status: 409 },
      )
    }
    console.error('[v0] Failed to create payroll earning rule:', error)
    return NextResponse.json({ error: 'Failed to create earning rule' }, { status: 500 })
  }
}
