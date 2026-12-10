import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import {
  holidayPatchSchema,
  serializeHoliday,
  toHolidayUpdateData,
} from '@/lib/national-holidays'

type RouteContext = { params: Promise<{ id: string }> }

async function access() {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return canManagePayroll(user.role)
    ? null
    : NextResponse.json({ error: 'Forbidden' }, { status: 403 })
}

export async function PATCH(req: NextRequest, { params }: RouteContext) {
  const denied = await access()
  if (denied) return denied

  const { id } = await params
  const parsed = holidayPatchSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid input' },
      { status: 400 },
    )
  }

  try {
    const holiday = await prisma.payrollNationalHoliday.update({
      where: { id },
      data: toHolidayUpdateData(parsed.data),
    })
    return NextResponse.json({ holiday: serializeHoliday(holiday) })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2025') {
        return NextResponse.json({ error: 'National holiday not found' }, { status: 404 })
      }
      if (error.code === 'P2002') {
        return NextResponse.json(
          { error: 'A national holiday already exists on this date' },
          { status: 409 },
        )
      }
    }
    console.error('[v0] Failed to update national holiday:', error)
    return NextResponse.json({ error: 'Failed to update national holiday' }, { status: 500 })
  }
}

export async function DELETE(_req: NextRequest, { params }: RouteContext) {
  const denied = await access()
  if (denied) return denied

  const { id } = await params
  try {
    await prisma.payrollNationalHoliday.delete({ where: { id } })
    return NextResponse.json({ deleted: true })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      return NextResponse.json({ error: 'National holiday not found' }, { status: 404 })
    }
    console.error('[v0] Failed to delete national holiday:', error)
    return NextResponse.json({ error: 'Failed to delete national holiday' }, { status: 500 })
  }
}
