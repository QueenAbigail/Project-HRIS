import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import { todayInJakarta, toDbDate } from '@/lib/salary-base'
import { payrollEarningInputSchema, serializeMasterEarning } from '@/lib/payroll-earnings'

type RouteContext = { params: Promise<{ id: string }> }

async function access() {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return canManagePayroll(user.role) ? null : NextResponse.json({ error: 'Forbidden' }, { status: 403 })
}

export async function PATCH(req: NextRequest, { params }: RouteContext) {
  const denied = await access()
  if (denied) return denied

  const parsed = payrollEarningInputSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 })
  }

  const { id } = await params
  const { name, calculationType, amount, isTaxable, status } = parsed.data

  try {
    const todayDate = toDbDate(todayInJakarta())

    const result = await prisma.$transaction(
      async (tx) => {
        const current = await tx.payrollEarning.findUnique({ where: { id } })
        if (!current) return { kind: 'not_found' as const }

        const oldNormalized = current.name.trim().toLowerCase()
        const newNormalized = name.toLowerCase()

        const allRows = await tx.payrollEarning.findMany({
          select: { id: true, name: true },
        })

        const siblingIds = allRows
          .filter((row) => row.name.trim().toLowerCase() === oldNormalized)
          .map((row) => row.id)

        if (newNormalized !== oldNormalized) {
          const conflict = allRows.some(
            (row) => !siblingIds.includes(row.id) && row.name.trim().toLowerCase() === newNormalized,
          )
          if (conflict) return { kind: 'duplicate' as const }
        }

        const updated = await tx.payrollEarning.update({
          where: { id },
          data: {
            name,
            calculationType,
            amount,
            isTaxable,
            status,
            effectiveTo: status === 'inactive' ? todayDate : null,
          },
        })

        if (siblingIds.length > 1) {
          const otherSiblingIds = siblingIds.filter((siblingId) => siblingId !== id)
          if (otherSiblingIds.length > 0) {
            await tx.payrollEarning.updateMany({
              where: { id: { in: otherSiblingIds } },
              data: {
                name,
                status,
                effectiveTo: status === 'inactive' ? todayDate : null,
              },
            })
          }
        }

        return { kind: 'ok' as const, rule: serializeMasterEarning(updated) }
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    )

    if (result.kind === 'not_found') {
      return NextResponse.json({ error: 'Earning rule not found' }, { status: 404 })
    }
    if (result.kind === 'duplicate') {
      return NextResponse.json(
        { error: 'An earning rule with this name already exists.' },
        { status: 409 },
      )
    }

    return NextResponse.json(result.rule)
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
      return NextResponse.json(
        { error: 'Concurrent update detected. Please try again.' },
        { status: 409 },
      )
    }
    console.error('[v0] Failed to update earning rule:', error)
    return NextResponse.json({ error: 'Failed to update earning rule' }, { status: 500 })
  }
}

export async function DELETE(_req: NextRequest, { params }: RouteContext) {
  const denied = await access()
  if (denied) return denied

  const { id } = await params

  try {
    const todayDate = toDbDate(todayInJakarta())

    const updated = await prisma.$transaction(
      async (tx) => {
        const current = await tx.payrollEarning.findUnique({ where: { id } })
        if (!current) return null

        const normalized = current.name.trim().toLowerCase()
        const siblingIds = (
          await tx.payrollEarning.findMany({ select: { id: true, name: true } })
        )
          .filter((row) => row.name.trim().toLowerCase() === normalized)
          .map((row) => row.id)

        await tx.payrollEarning.updateMany({
          where: { id: { in: siblingIds } },
          data: { status: 'inactive', effectiveTo: todayDate },
        })

        return tx.payrollEarning.findUnique({ where: { id } })
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    )

    if (!updated) {
      return NextResponse.json({ error: 'Earning rule not found' }, { status: 404 })
    }

    return NextResponse.json(serializeMasterEarning(updated))
  } catch (error) {
    console.error('[v0] Failed to deactivate earning rule:', error)
    return NextResponse.json({ error: 'Failed to deactivate earning rule' }, { status: 500 })
  }
}
