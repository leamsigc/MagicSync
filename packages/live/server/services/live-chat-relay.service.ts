import { and, desc, eq, isNotNull } from 'drizzle-orm'
import { useDrizzle } from '#layers/BaseDB/server/utils/drizzle'
import { liveChatMessages, liveChatPollState, liveDestinations, socialMediaAccounts } from '#layers/BaseDB/db/schema'
import { decryptKey } from '#layers/BaseAuth/server/utils/AuthHelpers'
import { fetchFacebookLiveComments } from './facebook-live.service'

/**
 * Unified live chat relay.
 *
 * Polls the connected platform(s) for new comments, normalizes and dedupes
 * them into `live_chat_messages`, and fans them out to every SSE subscriber
 * (app panels and the OBS overlay). One timer per platform per session; the
 * timers live in the Nitro server process (self-hosted/Docker deployment).
 */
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

async function pollFacebook(sessionId: string): Promise<void> {
  const db = useDrizzle()
  const destination = await db
    .select()
    .from(liveDestinations)
    .where(and(
      eq(liveDestinations.sessionId, sessionId),
      eq(liveDestinations.platform, 'facebook'),
      isNotNull(liveDestinations.liveVideoId)
    ))
    .limit(1)
    .get()
  if (!destination?.socialAccountId || !destination.liveVideoId) return

  const account = await db
    .select()
    .from(socialMediaAccounts)
    .where(eq(socialMediaAccounts.id, destination.socialAccountId))
    .get()
  if (!account) return

  const token = await decryptKey(account.accessTokenEncrypted || account.accessToken)
  if (!token) return

  const state = stateFor(sessionId)
  if (state.polling.has('facebook')) return
  state.polling.add('facebook')

  try {
    const pollState = await db
      .select()
      .from(liveChatPollState)
      .where(and(eq(liveChatPollState.sessionId, sessionId), eq(liveChatPollState.platform, 'facebook')))
      .get()

    const comments = await fetchFacebookLiveComments({
      accessToken: token,
      liveVideoId: destination.liveVideoId,
      since: pollState?.cursor ?? null,
      limit: 100
    })
    if (comments.length === 0) return

    let newest: Date | null = null
    for (const comment of comments) {
      const inserted = await db
        .insert(liveChatMessages)
        .values({
          id: crypto.randomUUID(),
          sessionId,
          platform: 'facebook',
          externalId: comment.externalId,
          authorId: comment.authorId,
          authorName: comment.authorName,
          message: comment.message,
          createdAt: comment.createdAt,
          receivedAt: new Date()
        })
        .onConflictDoNothing()
        .returning({ id: liveChatMessages.id })
      if (comment.createdAt && (!newest || comment.createdAt > newest)) newest = comment.createdAt
      if (inserted.length === 0) continue
      const row = await db
        .select()
        .from(liveChatMessages)
        .where(eq(liveChatMessages.id, inserted[0]!.id))
        .get()
      if (!row) continue
      const normalized = toNormalized(row)
      for (const subscriber of state.subscribers) {
        try {
          subscriber(normalized)
        } catch {
          // A broken subscriber must not stop the relay.
        }
      }
    }

    if (newest) {
      await db
        .insert(liveChatPollState)
        .values({ sessionId, platform: 'facebook', cursor: newest.toISOString(), updatedAt: new Date() })
        .onConflictDoUpdate({
          target: [liveChatPollState.sessionId, liveChatPollState.platform],
          set: { cursor: newest.toISOString(), updatedAt: new Date() }
        })
    }
  } catch (error) {
    log.warn({ message: 'Facebook live chat poll failed', error: error instanceof Error ? error.message : String(error) })
  } finally {
    state.polling.delete('facebook')
  }
}

export const liveChatRelay = {
  async start(sessionId: string): Promise<void> {
    const db = useDrizzle()
    const destinations = await db
      .select()
      .from(liveDestinations)
      .where(and(
        eq(liveDestinations.sessionId, sessionId),
        eq(liveDestinations.platform, 'facebook'),
        isNotNull(liveDestinations.liveVideoId)
      ))
    if (destinations.length === 0) return

    const state = stateFor(sessionId)
    if (!state.timers.has('facebook')) {
      const timer = setInterval(() => {
        void pollFacebook(sessionId)
      }, POLL_INTERVAL_MS)
      timer.unref?.()
      state.timers.set('facebook', timer)
    }
    await pollFacebook(sessionId)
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

  async history(sessionId: string, options: { limit?: number, platform?: string } = {}): Promise<NormalizedChatMessage[]> {
    const db = useDrizzle()
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 200)
    const where = options.platform
      ? and(eq(liveChatMessages.sessionId, sessionId), eq(liveChatMessages.platform, options.platform as never))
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
