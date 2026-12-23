import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/system'
import { parseBusinessDate, parseSiteDateTime } from '@/lib/timezone'

interface MarkAttendanceRequest {
  userId: string
  date: string // YYYY-MM-DD
  locationId: string
  status?: 'PRESENT' | 'LATE' | 'ABSENT' | 'LEAVE' | 'NOT_CHECKED_IN'
  checkInDate?: string // YYYY-MM-DD
  checkInTime?: string // HH:MM
  checkOutDate?: string // YYYY-MM-DD
  checkOutTime?: string // HH:MM
  notes?: string
  lateMinutes?: number
}

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const VALID_STATUSES = ['PRESENT', 'LATE', 'ABSENT', 'LEAVE', 'NOT_CHECKED_IN'] as const

export async function POST(request: NextRequest) {
  try {
    const user = await getCurrentUser()
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'HR_ADMIN') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const body: MarkAttendanceRequest = await request.json()

    // Validate required fields
    if (!body.userId || !body.date || !body.locationId) {
      return NextResponse.json(
        { error: 'Missing required fields: userId, date, locationId, status' },
        { status: 400 }
      )
    }

    if (!DATE_ONLY_PATTERN.test(body.date)) {
      return NextResponse.json(
        { error: 'Invalid date format. Use YYYY-MM-DD' },
        { status: 400 }
      )
    }

    const requestedStatus = body.status || 'NOT_CHECKED_IN'
    if (!VALID_STATUSES.includes(requestedStatus)) {
      return NextResponse.json({ error: 'Invalid attendance status' }, { status: 400 })
    }

    const attendanceDate = parseBusinessDate(body.date)
    if (Number.isNaN(attendanceDate.getTime())) {
      return NextResponse.json(
        { error: 'Invalid date format. Use YYYY-MM-DD' },
        { status: 400 }
      )
    }

    const [site, targetEmployee] = await Promise.all([
      prisma.site.findUnique({
        where: { id: body.locationId },
        select: { id: true, companyId: true, timezone: true },
      }),
      prisma.user.findUnique({
        where: { id: body.userId },
        select: { id: true, companyId: true },
      }),
    ])

    if (!site) {
      return NextResponse.json({ error: 'Location not found' }, { status: 404 })
    }
    if (!targetEmployee) {
      return NextResponse.json({ error: 'Employee not found' }, { status: 404 })
    }
    if (
      user.role !== 'SUPER_ADMIN' &&
      (!user.companyId ||
        (site.companyId !== user.companyId && targetEmployee.companyId !== user.companyId))
    ) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const siteTimezone = site.timezone || 'WIB'

    // Parse check-in / check-out using explicit dates and the site timezone
    let parsedCheckIn: Date | null = null
    let parsedCheckOut: Date | null = null

    if (body.checkInTime) {
      const checkInDateStr = body.checkInDate || body.date
      if (!DATE_ONLY_PATTERN.test(checkInDateStr)) {
        return NextResponse.json({ error: 'Invalid check-in date format. Use YYYY-MM-DD' }, { status: 400 })
      }
      parsedCheckIn = parseSiteDateTime(checkInDateStr, body.checkInTime, siteTimezone)
      if (Number.isNaN(parsedCheckIn.getTime())) {
        return NextResponse.json({ error: 'Invalid check-in time format. Use HH:MM' }, { status: 400 })
      }
    }

    if (body.checkOutTime) {
      const checkOutDateStr = body.checkOutDate || body.date
      if (!DATE_ONLY_PATTERN.test(checkOutDateStr)) {
        return NextResponse.json({ error: 'Invalid check-out date format. Use YYYY-MM-DD' }, { status: 400 })
      }
      parsedCheckOut = parseSiteDateTime(checkOutDateStr, body.checkOutTime, siteTimezone)
      if (Number.isNaN(parsedCheckOut.getTime())) {
        return NextResponse.json({ error: 'Invalid check-out time format. Use HH:MM' }, { status: 400 })
      }
    }

    // Check if attendance record already exists for this user and date
    const existingAttendance = await prisma.attendance.findUnique({
      where: {
        userId_date: {
          userId: body.userId,
          date: attendanceDate,
        },
      },
    })

    const effectiveCheckIn = parsedCheckIn ?? existingAttendance?.actualCheckIn ?? null
    const effectiveCheckOut = parsedCheckOut ?? existingAttendance?.actualCheckOut ?? null

    if (effectiveCheckIn && effectiveCheckOut && effectiveCheckOut.getTime() <= effectiveCheckIn.getTime()) {
      return NextResponse.json(
        { error: 'Check-out date and time must be after check-in date and time.' },
        { status: 400 }
      )
    }

    const lateMinutes = Math.max(0, Number(body.lateMinutes) || 0)
    const derivedStatus = effectiveCheckIn
      ? (requestedStatus === 'LATE' || lateMinutes > 0 ? 'LATE' : 'PRESENT')
      : requestedStatus

    let result

    if (existingAttendance) {
      // Update existing record without wiping already recorded timestamps
      result = await prisma.attendance.update({
        where: {
          id: existingAttendance.id,
        },
        data: {
          locationId: body.locationId,
          status: derivedStatus,
          actualCheckIn: effectiveCheckIn,
          actualCheckOut: effectiveCheckOut,
          lateMinutes,
          notes: body.notes ?? existingAttendance.notes,
        },
      })
    } else {
      // Create new record
      result = await prisma.attendance.create({
        data: {
          userId: body.userId,
          date: attendanceDate,
          locationId: body.locationId,
          status: derivedStatus,
          actualCheckIn: parsedCheckIn,
          actualCheckOut: parsedCheckOut,
          lateMinutes,
          notes: body.notes || null,
        },
      })
    }

    return NextResponse.json({
      success: true,
      message: existingAttendance ? 'Attendance updated' : 'Attendance created',
      data: result,
    })
  } catch (error) {
    console.error('[v0] Failed to mark attendance:', error)
    return NextResponse.json(
      { error: 'Failed to save attendance record' },
      { status: 500 }
    )
  }
}
