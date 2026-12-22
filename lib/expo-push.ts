const EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send'
const EXPO_PUSH_BATCH_SIZE = 100
const EXPO_TOKEN_PATTERN = /^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/

export interface ExpoPushMessage {
  to: string
  title: string
  body: string
  sound?: 'default' | null
  priority?: 'default' | 'normal' | 'high'
  data?: Record<string, unknown>
}

export interface ExpoPushResult {
  attemptedCount: number
  sentCount: number
}

export function isValidExpoPushToken(token: string | null | undefined): token is string {
  return typeof token === 'string' && EXPO_TOKEN_PATTERN.test(token.trim())
}

export async function sendExpoPushMessages(messages: ExpoPushMessage[]): Promise<ExpoPushResult> {
  const validMessages = messages
    .map((m) => ({ ...m, to: m.to.trim() }))
    .filter((m) => isValidExpoPushToken(m.to))

  if (validMessages.length === 0) {
    return { attemptedCount: 0, sentCount: 0 }
  }

  let sentCount = 0

  for (let i = 0; i < validMessages.length; i += EXPO_PUSH_BATCH_SIZE) {
    const batch = validMessages.slice(i, i + EXPO_PUSH_BATCH_SIZE)
    try {
      const response = await fetch(EXPO_PUSH_ENDPOINT, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Accept-Encoding': 'gzip, deflate',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(5_000),
      })

      if (!response.ok) {
        console.error('[v0] Expo push batch failed with HTTP status:', response.status)
        continue
      }

      const payload: unknown = await response.json().catch(() => null)
      const tickets =
        payload && typeof payload === 'object' && Array.isArray((payload as { data?: unknown }).data)
          ? (payload as { data: Array<{ status?: string }> }).data
          : []

      sentCount += tickets.filter((ticket) => ticket?.status === 'ok').length
    } catch (error) {
      console.error('[v0] Expo push batch exception:', error)
    }
  }

  return { attemptedCount: validMessages.length, sentCount }
}
