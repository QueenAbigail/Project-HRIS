import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/system'
import { canManagePayroll } from '@/lib/authorization'
import {
  holidayInputSchema,
  serializeHoliday,
  toHolidayCreateData,
} from '@/lib/national-holidays'

async function access() {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return canManagePayroll(user.role)
    ? null
    : NextResponse.json({ error: 'Forbidden' }, { status: 403 })
}

export async function GET(req: NextRequest) {
  const denied = await access()
  if (denied) return denied

  const yearParam = req.nextUrl.searchParams.get('year')
  let yearFilter: number | undefined
  if (yearParam !== null && yearParam !== '' && yearParam !== 'all') {
    const parsedYear = Number(yearParam)
    if (!Number.isInteger(parsedYear) || parsedYear < 2000 || parsedYear > 2100) {
      return NextResponse.json({ error: 'Invalid year filter' }, { status: 400 })
    }
    yearFilter = parsedYear
  }

  try {
    const holidays = await prisma.payrollNationalHoliday.findMany({
      where: yearFilter !== undefined ? { year: yearFilter } : undefined,
      orderBy: [{ date: 'asc' }],
    })
    return NextResponse.json({ holidays: holidays.map(serializeHoliday) })
  } catch (error) {
    console.error('[v0] Failed to fetch national holidays:', error)
    return NextResponse.json({ error: 'Failed to fetch national holidays' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const denied = await access()
  if (denied) return denied

  const parsed = holidayInputSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid input' },
      { status: 400 },
    )
  }

  try {
    const holiday = await prisma.payrollNationalHoliday.create({
      data: toHolidayCreateData(parsed.data),
    })
    return NextResponse.json({ holiday: serializeHoliday(holiday) }, { status: 201 })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return NextResponse.json(
        { error: 'A national holiday already exists on this date' },
        { status: 409 },
      )
    }
    console.error('[v0] Failed to create national holiday:', error)
    return NextResponse.json({ error: 'Failed to create national holiday' }, { status: 500 })
  }
}
