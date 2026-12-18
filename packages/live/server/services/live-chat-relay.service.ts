import { and, desc, eq, inArray, isNotNull } from 'drizzle-orm'
import { useDrizzle } from '#layers/BaseDB/server/utils/drizzle'
import { liveChatMessages, liveChatPollState, liveDestinations, socialMediaAccounts } from '#layers/BaseDB/db/schema'
import { decryptKey } from '#layers/BaseAuth/server/utils/AuthHelpers'
import { fetchFacebookLiveComments } from './facebook-live.service'
import { fetchYouTubeLiveComments } from './youtube-live.service'
import { isSupportedRelayPlatform, normalizeLivePlatformFilter, SUPPORTED_RELAY_PLATFORMS } from '../utils/platform'

const ACTIVE_DESTINATION_STATUSES = ['ready', 'live'] as const

export interface NormalizedChatMessage {
  id: string
  sessionId: string
  platform: string
  externalId: string
  authorId: string | null
  authorName: string | null
  message: string
  createdAt: string | null
  receivedAt: string
}

type Subscriber = (message: NormalizedChatMessage) => void

interface RelayState {
  subscribers: Set<Subscriber>
  timers: Map<string, ReturnType<typeof setInterval>>
  polling: Set<string>
}

interface ActiveDestination {
  id: string
  platform: string
  liveVideoId: string
  socialAccountId: string
}

interface NormalizedComment {
  externalId: string
  authorId: string | null
  authorName: string | null
  message: string
  createdAt: Date | null
}

const relays = new Map<string, RelayState>()
const POLL_INTERVAL_MS = Number(process.env.MAGICSYNC_LIVE_CHAT_POLL_MS || 3000)

function stateFor(sessionId: string): RelayState {
  let state = relays.get(sessionId)
  if (!state) {
    state = { subscribers: new Set(), timers: new Map(), polling: new Set() }
    relays.set(sessionId, state)
  }
  return state
}

function toNormalized(row: typeof liveChatMessages.$inferSelect): NormalizedChatMessage {
  return {
    id: row.id,
    sessionId: row.sessionId,
    platform: row.platform,
    externalId: row.externalId,
    authorId: row.authorId,
    authorName: row.authorName,
    message: row.message,
    createdAt: row.createdAt ? row.createdAt.toISOString() : null,
    receivedAt: row.receivedAt.toISOString()
  }
}

function pollKey(destination: ActiveDestination): string {
  return `${destination.platform}:${destination.id}`
}

function normalizeComment(comment: NormalizedComment) {
  return {
    externalId: comment.externalId,
    authorId: comment.authorId,
    authorName: comment.authorName,
    message: comment.message,
    createdAt: comment.createdAt
  }
}

async function getActiveDestinations(sessionId: string): Promise<ActiveDestination[]> {
  const db = useDrizzle()
  const rows = await db
    .select({
      id: liveDestinations.id,
      platform: liveDestinations.platform,
      liveVideoId: liveDestinations.liveVideoId,
      socialAccountId: liveDestinations.socialAccountId
    })
    .from(liveDestinations)
    .where(and(
      eq(liveDestinations.sessionId, sessionId),
      inArray(liveDestinations.platform, [...SUPPORTED_RELAY_PLATFORMS]),
      inArray(liveDestinations.status, [...ACTIVE_DESTINATION_STATUSES]),
      isNotNull(liveDestinations.liveVideoId),
      isNotNull(liveDestinations.socialAccountId)
    ))
  return rows.filter((row): row is ActiveDestination => typeof row.liveVideoId === 'string' && typeof row.socialAccountId === 'string')
}

async function getAccessToken(socialAccountId: string): Promise<string | null> {
  const db = useDrizzle()
  const account = await db
    .select({ accessTokenEncrypted: socialMediaAccounts.accessTokenEncrypted, accessToken: socialMediaAccounts.accessToken })
    .from(socialMediaAccounts)
    .where(eq(socialMediaAccounts.id, socialAccountId))
    .get()
  if (!account) return null
  return decryptKey(account.accessTokenEncrypted || account.accessToken)
}

async function getPollCursor(sessionId: string, platform: string): Promise<string | null> {
  const db = useDrizzle()
  const pollState = await db
    .select({ cursor: liveChatPollState.cursor })
    .from(liveChatPollState)
    .where(and(eq(liveChatPollState.sessionId, sessionId), eq(liveChatPollState.platform, platform as never)))
    .get()
  return pollState?.cursor ?? null
}

async function savePollCursor(sessionId: string, platform: string, cursor: string): Promise<void> {
  const db = useDrizzle()
  await db
    .insert(liveChatPollState)
    .values({ sessionId, platform: platform as never, cursor, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: [liveChatPollState.sessionId, liveChatPollState.platform],
      set: { cursor, updatedAt: new Date() }
    })
}

function notifySafely(subscriber: Subscriber, message: NormalizedChatMessage): void {
  try {
    subscriber(message)
  } catch {
    return
  }
}

async function fanOutComment(state: RelayState, message: NormalizedChatMessage): Promise<void> {
  for (const subscriber of state.subscribers) {
    notifySafely(subscriber, message)
  }
}

async function insertComment(sessionId: string, platform: string, comment: NormalizedComment): Promise<NormalizedChatMessage | null> {
  const db = useDrizzle()
  const inserted = await db
    .insert(liveChatMessages)
    .values({
      id: crypto.randomUUID(),
      sessionId,
      platform: platform as never,
      externalId: comment.externalId,
      authorId: comment.authorId,
      authorName: comment.authorName,
      message: comment.message,
      createdAt: comment.createdAt,
      receivedAt: new Date()
    })
    .onConflictDoNothing()
    .returning()
  const row = inserted[0]
  return row ? toNormalized(row) : null
}

async function storeComments(sessionId: string, platform: string, comments: NormalizedComment[], state: RelayState): Promise<void> {
  for (const comment of comments) {
    const normalized = await insertComment(sessionId, platform, normalizeComment(comment))
    if (normalized) await fanOutComment(state, normalized)
  }
}

function newestCreatedAt(comments: NormalizedComment[]): Date | null {
  const dates = comments.map(comment => comment.createdAt).filter((date): date is Date => date instanceof Date)
  if (dates.length === 0) return null
  return new Date(Math.max(...dates.map(date => date.getTime())))
}

async function pollFacebookDestination(sessionId: string, destination: ActiveDestination, state: RelayState): Promise<void> {
  const token = await getAccessToken(destination.socialAccountId)
  if (!token) return
  const cursor = await getPollCursor(sessionId, 'facebook')
  const comments = await fetchFacebookLiveComments({ accessToken: token, liveVideoId: destination.liveVideoId, since: cursor, limit: 100 })
  if (comments.length === 0) return
  await storeComments(sessionId, 'facebook', comments, state)
  const newest = newestCreatedAt(comments)
  if (newest) await savePollCursor(sessionId, 'facebook', newest.toISOString())
}

async function pollYouTubeDestination(sessionId: string, destination: ActiveDestination, state: RelayState): Promise<void> {
  const token = await getAccessToken(destination.socialAccountId)
  if (!token) return
  const cursor = await getPollCursor(sessionId, 'youtube')
  const result = await fetchYouTubeLiveComments({ accessToken: token, liveVideoId: destination.liveVideoId, pageToken: cursor, limit: 100 })
  if (result.comments.length > 0) await storeComments(sessionId, 'youtube', result.comments, state)
  if (result.nextPageToken) await savePollCursor(sessionId, 'youtube', result.nextPageToken)
}

async function dispatchPoll(sessionId: string, destination: ActiveDestination, state: RelayState): Promise<void> {
  if (destination.platform === 'tiktok') return
  if (destination.platform === 'youtube') return pollYouTubeDestination(sessionId, destination, state)
  await pollFacebookDestination(sessionId, destination, state)
}

async function pollDestination(sessionId: string, destination: ActiveDestination): Promise<void> {
  const state = stateFor(sessionId)
  const key = pollKey(destination)
  if (state.polling.has(key)) return
  state.polling.add(key)
  try {
    await dispatchPoll(sessionId, destination, state)
  } catch (error) {
    log.warn({ message: 'Live chat poll failed', platform: destination.platform, sessionId, error: error instanceof Error ? error.message : String(error) })
  } finally {
    state.polling.delete(key)
  }
}

function startDestinationTimer(sessionId: string, destination: ActiveDestination): boolean {
  const state = stateFor(sessionId)
  const key = pollKey(destination)
  if (state.timers.has(key)) return false
  const timer = setInterval(() => {
    void pollDestination(sessionId, destination)
  }, POLL_INTERVAL_MS)
  timer.unref?.()
  state.timers.set(key, timer)
  return true
}

export const liveChatRelay = {
  async start(sessionId: string): Promise<void> {
    const destinations = await getActiveDestinations(sessionId)
    for (const destination of destinations) {
      if (!isSupportedRelayPlatform(destination.platform) || destination.platform === 'tiktok') continue
      const started = startDestinationTimer(sessionId, destination)
      if (started) await pollDestination(sessionId, destination)
    }
  },

  /** Re-read destinations and reconcile timers without dropping SSE subscribers. */
  async refresh(sessionId: string): Promise<void> {
    const state = relays.get(sessionId)
    if (state) {
      for (const timer of state.timers.values()) clearInterval(timer)
      state.timers.clear()
    }
    await this.start(sessionId)
  },

  async stop(sessionId: string): Promise<void> {
    const state = relays.get(sessionId)
    if (!state) return
    for (const timer of state.timers.values()) clearInterval(timer)
    state.timers.clear()
    state.subscribers.clear()
    relays.delete(sessionId)
  },

  subscribe(sessionId: string, subscriber: Subscriber): () => void {
    const state = stateFor(sessionId)
    state.subscribers.add(subscriber)
    return () => state.subscribers.delete(subscriber)
  },

  status(sessionId: string) {
    const state = relays.get(sessionId)
    return {
      polling: state ? [...state.timers.keys()] : [],
      subscribers: state?.subscribers.size ?? 0
    }
  },

  async history(sessionId: string, options: { limit?: number; platform?: string } = {}): Promise<NormalizedChatMessage[]> {
    const db = useDrizzle()
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 200)
    const platform = normalizeLivePlatformFilter(options.platform)
    const where = platform
      ? and(eq(liveChatMessages.sessionId, sessionId), eq(liveChatMessages.platform, platform as never))
      : eq(liveChatMessages.sessionId, sessionId)
    const rows = await db
      .select()
      .from(liveChatMessages)
      .where(where)
      .orderBy(desc(liveChatMessages.receivedAt))
      .limit(limit)
    return rows.reverse().map(toNormalized)
  }
}
