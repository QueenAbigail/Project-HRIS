import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { Prisma, type NotificationType } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { isValidExpoPushToken, sendExpoPushMessages, type ExpoPushMessage } from '@/lib/expo-push'

const MAX_BODY_BYTES = 8_000
const RATE_WINDOW_MS = 60_000
const SOS_MAX_PER_WINDOW = 3
const DEFAULT_MAX_PER_WINDOW = 20

const rateBuckets = new Map<string, { count: number; resetAt: number }>()

const ALLOWED_EVENT_TYPES = ['sos', 'leave', 'patrol', 'bko'] as const
type MobileEventType = (typeof ALLOWED_EVENT_TYPES)[number]

const ALLOWED_KEYS_BY_EVENT: Record<MobileEventType, string[]> = {
  sos: ['eventType', 'lat', 'lng'],
  leave: ['eventType', 'leaveId'],
  patrol: ['eventType', 'patrolId'],
  bko: ['eventType', 'bkoId'],
}

function isRateLimited(key: string, maxAttempts: number) {
  const now = Date.now()
  const existing = rateBuckets.get(key)
  if (!existing || existing.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS })
    return false
  }
  existing.count += 1
  return existing.count > maxAttempts
}

function isFiniteInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function nonEmptyString(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > maxLength) return null
  return trimmed
}

function validUuid(value: unknown): string | null {
  const s = nonEmptyString(value, 64)
  return s && UUID_PATTERN.test(s) ? s : null
}

function formatDateIso(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function getLeaveTitle(leaveType: string): string {
  const normalized = leaveType.toLowerCase()
  if (normalized.includes('tukar')) return 'Pengajuan Tukar Shift Baru'
  if (normalized.includes('sakit')) return 'Pengajuan Sakit Baru'
  return 'Pengajuan Izin/Cuti Baru'
}

function getLeaveBody(applicantName: string, leaveType: string, startDate: string, endDate: string): string {
  const range = startDate === endDate ? startDate : `${startDate} s/d ${endDate}`
  return `${applicantName} mengajukan ${leaveType} (${range}).`
}

interface RecipientDraft {
  userId: string
  expoPushToken: string | null
  title: string
  body: string
  type: NotificationType
  metadata: Prisma.InputJsonObject
  priority: 'default' | 'high'
}

async function verifyBearerUser(request: Request) {
  const authorization = request.headers.get('authorization')?.trim() || ''
  const match = authorization.match(/^Bearer\s+(.+)$/i)
  const token = match?.[1]?.trim()
  if (!token) return null

  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL
  const serverKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serverKey) {
    throw new Error('SUPABASE_SERVER_CONFIG_MISSING')
  }

  const supabase = createClient(supabaseUrl, serverKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data, error } = await supabase.auth.getUser(token)
  if (error || !data.user) return null
  return data.user
}

async function hasExistingEntityNotification(
  eventType: Exclude<MobileEventType, 'sos'>,
  idKey: 'leaveId' | 'patrolId' | 'bkoId',
  entityId: string,
) {
  const existing = await prisma.notification.findFirst({
    where: {
      AND: [
        { metadata: { path: ['type'], equals: eventType } },
        { metadata: { path: [idKey], equals: entityId } },
      ],
    },
    select: { id: true },
  })
  return Boolean(existing)
}

function sanitizePushData(metadata: Prisma.InputJsonObject): Record<string, unknown> {
  const { reason: _reason, attachmentUrl: _attachmentUrl, ...safe } = metadata
  return safe
}

export async function POST(request: Request) {
  try {
    const contentLengthHeader = request.headers.get('content-length')
    if (contentLengthHeader !== null) {
      const contentLength = Number(contentLengthHeader)
      if (!Number.isFinite(contentLength) || contentLength < 0 || contentLength > MAX_BODY_BYTES) {
        return NextResponse.json(
          { error: contentLength > MAX_BODY_BYTES ? 'Payload too large' : 'Invalid Content-Length header' },
          { status: contentLength > MAX_BODY_BYTES ? 413 : 400 },
        )
      }
    }

    let authUser
    try {
      authUser = await verifyBearerUser(request)
    } catch (configError) {
      console.error('[v0] Mobile notifications config error:', configError)
      return NextResponse.json({ error: 'Server configuration error' }, { status: 500 })
    }

    if (!authUser) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    let body: Record<string, unknown>
    try {
      const rawBody = await request.text()
      if (Buffer.byteLength(rawBody, 'utf8') > MAX_BODY_BYTES) {
        return NextResponse.json({ error: 'Payload too large' }, { status: 413 })
      }
      const parsed: unknown = JSON.parse(rawBody)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return NextResponse.json({ error: 'Body must be a JSON object' }, { status: 400 })
      }
      body = parsed as Record<string, unknown>
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    const eventTypeRaw = body.eventType
    if (!ALLOWED_EVENT_TYPES.includes(eventTypeRaw as MobileEventType)) {
      return NextResponse.json({ error: 'Unsupported eventType' }, { status: 400 })
    }
    const eventType = eventTypeRaw as MobileEventType

    const allowedKeys = ALLOWED_KEYS_BY_EVENT[eventType]
    const unknownKeys = Object.keys(body).filter((key) => !allowedKeys.includes(key))
    if (unknownKeys.length > 0) {
      return NextResponse.json(
        { error: 'Unexpected fields', fields: unknownKeys },
        { status: 400 }
      )
    }

    const maxPerWindow = eventType === 'sos' ? SOS_MAX_PER_WINDOW : DEFAULT_MAX_PER_WINDOW
    if (isRateLimited(`${authUser.id}:${eventType}`, maxPerWindow)) {
      return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
    }

    const sender = await prisma.user.findUnique({
      where: { id: authUser.id },
      select: {
        id: true,
        name: true,
        role: true,
        status: true,
        position: true,
        avatar: true,
        phoneNumber: true,
        siteId: true,
        site: { select: { name: true } },
      },
    })

    if (!sender || sender.status !== 'ACTIVE') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const sentAt = new Date().toISOString()
    const drafts: RecipientDraft[] = []

    if (eventType === 'sos') {
      const { lat, lng } = body
      if (!isFiniteInRange(lat, -90, 90) || !isFiniteInRange(lng, -180, 180)) {
        return NextResponse.json({ error: 'Valid lat and lng are required' }, { status: 400 })
      }

      const recipients = await prisma.user.findMany({
        where: {
          status: 'ACTIVE',
          id: { not: sender.id },
          OR: [
            { siteId: sender.siteId },
            { role: { in: ['SUPER_ADMIN', 'HR_ADMIN', 'MANAGER'] } },
          ],
        },
        select: { id: true, expoPushToken: true },
      })

      const title = 'SOS EMERGENCY!'
      const message = `${sender.name} mengirim sinyal darurat SOS dari ${sender.site.name}.`
      const metadata: Prisma.InputJsonObject = {
        type: 'sos',
        route: '/profile/notifications',
        lat,
        lng,
        sentAt,
        siteId: sender.siteId,
        siteName: sender.site.name,
        senderId: sender.id,
        senderName: sender.name,
        senderRole: sender.role,
        senderPhone: sender.phoneNumber,
        senderAvatar: sender.avatar,
        senderPosition: sender.position,
      }

      for (const recipient of recipients) {
        drafts.push({
          userId: recipient.id,
          expoPushToken: recipient.expoPushToken,
          title,
          body: message,
          type: 'SYSTEM',
          metadata,
          priority: 'high',
        })
      }
    } else if (eventType === 'leave') {
      const leaveId = validUuid(body.leaveId)
      if (!leaveId) {
        return NextResponse.json({ error: 'Valid leaveId is required' }, { status: 400 })
      }

      const leave = await prisma.leave.findUnique({
        where: { id: leaveId },
        include: {
          replacementUser: { select: { id: true, name: true, expoPushToken: true, status: true } },
        },
      })

      if (!leave) {
        return NextResponse.json({ error: 'Leave request not found' }, { status: 404 })
      }
      if (leave.userId !== sender.id) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
      }
      if (leave.status !== 'Pending') {
        return NextResponse.json({ error: 'Leave request is not pending' }, { status: 409 })
      }
      if (await hasExistingEntityNotification('leave', 'leaveId', leave.id)) {
        return NextResponse.json(
          { ok: true, eventType, deduplicated: true, createdCount: 0, pushAttemptedCount: 0, pushSentCount: 0 },
          { status: 200 },
        )
      }

      const startDate = formatDateIso(leave.startDate)
      const endDate = formatDateIso(leave.endDate)
      const title = getLeaveTitle(leave.leaveType)
      const message = getLeaveBody(sender.name, leave.leaveType, startDate, endDate)

      const baseMetadata: Prisma.InputJsonObject = {
        type: 'leave',
        route: '/profile/notifications',
        leaveId: leave.id,
        leaveType: leave.leaveType,
        status: leave.status,
        startDate,
        endDate,
        reason: leave.reason,
        attachmentUrl: leave.attachmentUrl,
        originalShiftType: leave.originalShiftType,
        targetShiftType: leave.targetShiftType,
        siteName: sender.site.name,
        sentAt,
        applicantId: sender.id,
        applicantName: sender.name,
        applicantAvatar: sender.avatar,
        applicantPosition: sender.position,
        replacementUserId: leave.replacementUser?.id ?? null,
        replacementUserName: leave.replacementUser?.name ?? null,
      }

      const admins = await prisma.user.findMany({
        where: {
          status: 'ACTIVE',
          role: { in: ['SUPER_ADMIN', 'HR_ADMIN'] },
          id: { not: sender.id },
        },
        select: { id: true, expoPushToken: true },
      })

      const adminIds = new Set(admins.map((a) => a.id))
      for (const admin of admins) {
        drafts.push({
          userId: admin.id,
          expoPushToken: admin.expoPushToken,
          title,
          body: message,
          type: 'SYSTEM',
          metadata: { ...baseMetadata, targetAudience: 'admin' },
          priority: 'high',
        })
      }

      if (
        leave.replacementUser &&
        leave.replacementUser.status === 'ACTIVE' &&
        leave.replacementUser.id !== sender.id &&
        !adminIds.has(leave.replacementUser.id)
      ) {
        drafts.push({
          userId: leave.replacementUser.id,
          expoPushToken: leave.replacementUser.expoPushToken,
          title,
          body: `${sender.name} mengajukan ${leave.leaveType} dengan Anda sebagai pengganti (${startDate}).`,
          type: 'SYSTEM',
          metadata: { ...baseMetadata, reason: null, attachmentUrl: null, targetAudience: 'replacement' },
          priority: 'high',
        })
      }
    } else if (eventType === 'patrol') {
      const patrolId = nonEmptyString(body.patrolId, 64)
      if (!patrolId) {
        return NextResponse.json({ error: 'Valid patrolId is required' }, { status: 400 })
      }

      const patrol = await prisma.patrol.findUnique({
        where: { id: patrolId },
        include: {
          patrolLocation: { select: { id: true, name: true } },
        },
      })

      if (!patrol) {
        return NextResponse.json({ error: 'Patrol record not found' }, { status: 404 })
      }
      if (patrol.userId !== sender.id) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
      }
      if (patrol.status === 'NOT_STARTED') {
        return NextResponse.json({ error: 'Patrol has not started' }, { status: 409 })
      }
      if (await hasExistingEntityNotification('patrol', 'patrolId', patrol.id)) {
        return NextResponse.json(
          { ok: true, eventType, deduplicated: true, createdCount: 0, pushAttemptedCount: 0, pushSentCount: 0 },
          { status: 200 },
        )
      }

      const admins = await prisma.user.findMany({
        where: {
          status: 'ACTIVE',
          role: { in: ['SUPER_ADMIN', 'HR_ADMIN'] },
          id: { not: sender.id },
        },
        select: { id: true, expoPushToken: true },
      })

      const title = 'Temuan Patroli!'
      const message = `${sender.name} melaporkan temuan patroli di ${patrol.patrolLocation.name}.`
      const metadata: Prisma.InputJsonObject = {
        type: 'patrol',
        route: `/patrol/${patrol.id}`,
        status: patrol.status,
        patrolId: patrol.id,
        locationId: patrol.patrolLocation.id,
        locationName: patrol.patrolLocation.name,
        reporterName: sender.name,
      }

      for (const admin of admins) {
        drafts.push({
          userId: admin.id,
          expoPushToken: admin.expoPushToken,
          title,
          body: message,
          type: 'SYSTEM',
          metadata,
          priority: 'high',
        })
      }
    } else if (eventType === 'bko') {
      const bkoId = validUuid(body.bkoId)
      if (!bkoId) {
        return NextResponse.json({ error: 'Valid bkoId is required' }, { status: 400 })
      }

      const bko = await prisma.bkoAssignment.findUnique({
        where: { id: bkoId },
        include: {
          leave: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  site: { select: { name: true } },
                },
              },
            },
          },
        },
      })

      if (!bko) {
        return NextResponse.json({ error: 'BKO assignment not found' }, { status: 404 })
      }
      if (bko.substituteId !== sender.id) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
      }
      if (bko.status !== 'Aktif') {
        return NextResponse.json({ error: 'BKO assignment is not active' }, { status: 409 })
      }
      if (await hasExistingEntityNotification('bko', 'bkoId', bko.id)) {
        return NextResponse.json(
          { ok: true, eventType, deduplicated: true, createdCount: 0, pushAttemptedCount: 0, pushSentCount: 0 },
          { status: 200 },
        )
      }

      const admins = await prisma.user.findMany({
        where: {
          status: 'ACTIVE',
          role: { in: ['SUPER_ADMIN', 'HR_ADMIN'] },
          id: { not: sender.id },
        },
        select: { id: true, expoPushToken: true },
      })

      const startDate = formatDateIso(bko.leave.startDate)
      const endDate = formatDateIso(bko.leave.endDate)
      const title = 'Backup BKO Diambil'
      const message = `${sender.name} mengambil backup BKO untuk ${bko.leave.user.name} (${startDate}).`
      const metadata: Prisma.InputJsonObject = {
        type: 'bko',
        bkoId: bko.id,
        route: '/profile/notifications',
        reason: bko.leave.reason,
        sentAt,
        endDate,
        leaveId: bko.leave.id,
        siteName: bko.leave.user.site.name,
        leaveType: bko.leave.leaveType,
        startDate,
        substituteId: sender.id,
        substituteName: sender.name,
        substituteAvatar: sender.avatar,
        substitutePosition: sender.position,
        replacedUserId: bko.leave.user.id,
        replacedUserName: bko.leave.user.name,
        targetAudience: 'admin',
      }

      for (const admin of admins) {
        drafts.push({
          userId: admin.id,
          expoPushToken: admin.expoPushToken,
          title,
          body: message,
          type: 'SYSTEM',
          metadata,
          priority: 'high',
        })
      }
    }

    if (drafts.length === 0) {
      return NextResponse.json(
        { ok: true, eventType, createdCount: 0, pushAttemptedCount: 0, pushSentCount: 0 },
        { status: 201 }
      )
    }

    const created = await prisma.notification.createMany({
      data: drafts.map((d) => ({
        userId: d.userId,
        title: d.title,
        body: d.body,
        type: d.type,
        isRead: false,
        metadata: d.metadata,
      })),
    })

    const pushMessages: ExpoPushMessage[] = drafts
      .filter((d) => isValidExpoPushToken(d.expoPushToken))
      .map((d) => ({
        to: d.expoPushToken!,
        title: d.title,
        body: d.body,
        sound: 'default',
        priority: d.priority,
        data: sanitizePushData(d.metadata),
      }))

    const pushResult = await sendExpoPushMessages(pushMessages)

    return NextResponse.json(
      {
        ok: true,
        eventType,
        createdCount: created.count,
        pushAttemptedCount: pushResult.attemptedCount,
        pushSentCount: pushResult.sentCount,
      },
      { status: 201 }
    )
  } catch (error) {
    console.error('[v0] Failed to process mobile notification:', error)
    return NextResponse.json({ error: 'Unable to send notification' }, { status: 500 })
  }
}

export const runtime = 'nodejs'
export const maxDuration = 15
