import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/system'
import { getIanaTimezone, parseBusinessDate } from '@/lib/timezone'

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

function formatSiteTime(timestamp: Date, timezone?: string | null): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: getIanaTimezone(timezone),
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(timestamp)
}

export async function GET(request: Request) {
  try {
    const user = await getCurrentUser()
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'HR_ADMIN') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const { searchParams } = new URL(request.url)
    const employeeId = searchParams.get('employeeId')
    const date = searchParams.get('date')

    if (!employeeId || !date || !DATE_ONLY_PATTERN.test(date)) {
      return NextResponse.json(
        { error: 'Missing employeeId or valid date (YYYY-MM-DD)' },
        { status: 400 }
      )
    }

    const parsedDate = parseBusinessDate(date)

    if (user.role !== 'SUPER_ADMIN') {
      const targetEmployee = await prisma.user.findUnique({
        where: { id: employeeId },
        select: { companyId: true },
      })
      if (!targetEmployee) {
        return NextResponse.json({ hasCheckIn: false, hasCheckOut: false })
      }
      if (!user.companyId || targetEmployee.companyId !== user.companyId) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
      }
    }

    const attendance = await prisma.attendance.findUnique({
      where: {
        userId_date: {
          userId: employeeId,
          date: parsedDate,
        },
      },
      select: {
        actualCheckIn: true,
        actualCheckOut: true,
        location: { select: { timezone: true } },
      },
    })

    if (!attendance) {
      return NextResponse.json({ hasCheckIn: false, hasCheckOut: false })
    }

    const siteTimezone = attendance.location?.timezone || 'WIB'

    return NextResponse.json({
      hasCheckIn: !!attendance.actualCheckIn,
      hasCheckOut: !!attendance.actualCheckOut,
      timezone: siteTimezone,
      checkInTime: attendance.actualCheckIn
        ? formatSiteTime(new Date(attendance.actualCheckIn), siteTimezone)
        : undefined,
      checkOutTime: attendance.actualCheckOut
        ? formatSiteTime(new Date(attendance.actualCheckOut), siteTimezone)
        : undefined,
    })
  } catch (error) {
    console.error('[v0] Failed to check attendance:', error)
    return NextResponse.json({ error: 'Failed to check attendance' }, { status: 500 })
  }
}
