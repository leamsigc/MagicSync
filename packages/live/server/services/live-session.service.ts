import { and, desc, eq, inArray } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { useDrizzle } from '#layers/BaseDB/server/utils/drizzle'
import { businessAccessService } from '#layers/BaseDB/server/services/business-access.service'
import { liveDestinations, liveSessions, socialMediaAccounts } from '#layers/BaseDB/db/schema'
import { machineCanReach, machineTransition } from '#layers/BaseShared/shared/utils/state-machine'
import {
  LIVE_DESTINATION_STATES,
  liveDestinationMachine,
  liveSessionMachine,
} from '#layers/BaseDB/db/state-machines'
import { decryptKey } from '#layers/BaseAuth/server/utils/AuthHelpers'
import { encryptSecret } from '#layers/BaseDB/server/utils/publish-crypto'
import { resolveBusinessId, type LiveAuthContext } from '../utils/live-auth'
import { createFacebookLiveVideo } from './facebook-live.service'
import { liveChatRelay } from './live-chat-relay.service'

export type LivePlatform = 'facebook' | 'youtube' | 'instagram' | 'tiktok' | 'custom'

export interface CreateLiveSessionInput {
  businessId?: string
  title: string
  metadata?: Record<string, unknown>
}

export interface AddDestinationInput {
  platform: LivePlatform
  socialAccountId?: string
  accountName?: string
  rtmpUrl?: string
  streamKey?: string
  title?: string
  description?: string
}

async function assertBusinessAccess(auth: LiveAuthContext, businessId: string, event?: H3Event) {
  if (auth.businessId && auth.businessId !== businessId) {
    throw createError({ statusCode: 403, statusMessage: 'API key is not scoped to this business' })
  }
  const access = await businessAccessService.resolve(auth.userId, businessId, event)
  if (!access.success || !access.data) {
    throw createError({ statusCode: 404, statusMessage: 'Business not found' })
  }
  return access.data
}

async function loadSession(id: string) {
  const db = useDrizzle()
  const session = await db.select().from(liveSessions).where(eq(liveSessions.id, id)).get()
  if (!session) throw createError({ statusCode: 404, statusMessage: 'Live session not found' })
  return session
}

/** Never expose the encrypted stream key through the API. */
export function sanitizeDestination(row: typeof liveDestinations.$inferSelect) {
  const { streamKeyEncrypted: _secret, ...safe } = row
  return safe
}

export const liveSessionService = {
  async create(auth: LiveAuthContext, input: CreateLiveSessionInput, event?: H3Event) {
    const businessId = resolveBusinessId(auth, input.businessId)
    await assertBusinessAccess(auth, businessId, event)
    const db = useDrizzle()
    const id = crypto.randomUUID()
    const now = new Date()
    await db.insert(liveSessions).values({
      id,
      businessId,
      userId: auth.userId,
      title: (input.title ?? '').trim() || 'Live production',
      status: 'created',
      metadata: input.metadata ? JSON.stringify(input.metadata) : null,
      createdAt: now,
      updatedAt: now
    })
    return loadSession(id)
  },

  async list(auth: LiveAuthContext, businessIdInput: string | undefined, event?: H3Event) {
    const businessId = resolveBusinessId(auth, businessIdInput)
    await assertBusinessAccess(auth, businessId, event)
    const db = useDrizzle()
    return db
      .select()
      .from(liveSessions)
      .where(eq(liveSessions.businessId, businessId))
      .orderBy(desc(liveSessions.createdAt))
  },

  async get(auth: LiveAuthContext, id: string, event?: H3Event) {
    const db = useDrizzle()
    const session = await loadSession(id)
    await assertBusinessAccess(auth, session.businessId, event)
    const destinations = await db
      .select()
      .from(liveDestinations)
      .where(eq(liveDestinations.sessionId, id))
      .orderBy(desc(liveDestinations.createdAt))
    return { ...session, destinations: destinations.map(sanitizeDestination) }
  },

  async start(auth: LiveAuthContext, id: string, event?: H3Event) {
    const db = useDrizzle()
    const session = await loadSession(id)
    await assertBusinessAccess(auth, session.businessId, event)
    const start = machineTransition(liveSessionMachine, session.status, session.status === 'live' ? 'REARM' : 'START')
    if (!start.ok) {
      throw createError({ statusCode: 409, statusMessage: 'This session has ended' })
    }
    const now = new Date()
    await db
      .update(liveSessions)
      .set({ status: start.to, startedAt: session.startedAt ?? now, updatedAt: now })
      .where(eq(liveSessions.id, id))
    await liveChatRelay.start(id)
    return this.get(auth, id, event)
  },

  async end(auth: LiveAuthContext, id: string, event?: H3Event) {
    const db = useDrizzle()
    const session = await loadSession(id)
    await assertBusinessAccess(auth, session.businessId, event)
    const end = machineTransition(liveSessionMachine, session.status, 'END')
    if (!end.ok) {
      throw createError({ statusCode: 409, statusMessage: `Cannot end a session that is ${session.status}` })
    }
    const now = new Date()
    await db
      .update(liveSessions)
      .set({ status: end.to, endedAt: now, updatedAt: now })
      .where(eq(liveSessions.id, id))
    const endable = LIVE_DESTINATION_STATES.filter(from => machineCanReach(liveDestinationMachine, from, 'ended'))
    await db
      .update(liveDestinations)
      .set({ status: 'ended', updatedAt: now })
      .where(and(eq(liveDestinations.sessionId, id), inArray(liveDestinations.status, endable)))
    await liveChatRelay.stop(id)
    return { ok: true }
  },

  async addDestination(
    auth: LiveAuthContext,
    sessionId: string,
    input: AddDestinationInput,
    event?: H3Event
  ) {
    const db = useDrizzle()
    const session = await loadSession(sessionId)
    await assertBusinessAccess(auth, session.businessId, event)

    const now = new Date()
    const id = crypto.randomUUID()

    let rtmpUrl = input.rtmpUrl?.trim() ?? ''
    let streamKey = input.streamKey?.trim() ?? ''
    let liveVideoId: string | null = null
    let accountName = input.accountName?.trim() || null
    let socialAccountId: string | null = null

    if (input.platform === 'facebook') {
      if (!input.socialAccountId) {
        throw createError({ statusCode: 400, statusMessage: 'socialAccountId is required for Facebook' })
      }
      const account = await db
        .select()
        .from(socialMediaAccounts)
        .where(and(
          eq(socialMediaAccounts.id, input.socialAccountId),
          eq(socialMediaAccounts.businessId, session.businessId),
          eq(socialMediaAccounts.platform, 'facebook')
        ))
        .get()
      if (!account) {
        throw createError({ statusCode: 404, statusMessage: 'Facebook account not connected for this business' })
      }
      const token = await decryptKey(account.accessTokenEncrypted || account.accessToken)
      if (!token) {
        throw createError({ statusCode: 409, statusMessage: 'Facebook token unavailable; reconnect the account' })
      }
      const live = await createFacebookLiveVideo({
        accessToken: token,
        pageId: account.accountId,
        title: input.title || session.title,
        description: input.description
      })
      rtmpUrl = live.rtmpUrl
      streamKey = live.streamKey
      liveVideoId = live.liveVideoId
      accountName = account.accountName
      socialAccountId = account.id
    }
    else if (input.platform === 'custom') {
      if (!rtmpUrl || !streamKey) {
        throw createError({ statusCode: 400, statusMessage: 'rtmpUrl and streamKey are required for a custom destination' })
      }
    }
    else {
      throw createError({
        statusCode: 501,
        statusMessage: `${input.platform} live video creation is not implemented yet; use a custom RTMPS destination`
      })
    }

    if (!streamKey) {
      throw createError({ statusCode: 400, statusMessage: 'A stream key is required' })
    }

    await db.insert(liveDestinations).values({
      id,
      sessionId,
      platform: input.platform,
      socialAccountId,
      accountName,
      liveVideoId,
      rtmpUrl,
      streamKeyEncrypted: encryptSecret(streamKey),
      status: 'ready',
      createdAt: now,
      updatedAt: now
    })

    if (session.status === 'live' && input.platform === 'facebook') {
      await liveChatRelay.start(sessionId)
    }

    const row = await db.select().from(liveDestinations).where(eq(liveDestinations.id, id)).get()
    return {
      destination: row ? sanitizeDestination(row) : null,
      // Returned once so the app can start publishing. Never persisted client-side in plain text.
      ingest: { rtmpUrl, streamKey }
    }
  },

  async listDestinations(auth: LiveAuthContext, sessionId: string, event?: H3Event) {
    const db = useDrizzle()
    const session = await loadSession(sessionId)
    await assertBusinessAccess(auth, session.businessId, event)
    const rows = await db
      .select()
      .from(liveDestinations)
      .where(eq(liveDestinations.sessionId, sessionId))
      .orderBy(desc(liveDestinations.createdAt))
    return rows.map(sanitizeDestination)
  },

  async removeDestination(auth: LiveAuthContext, sessionId: string, destinationId: string, event?: H3Event) {
    const db = useDrizzle()
    const session = await loadSession(sessionId)
    await assertBusinessAccess(auth, session.businessId, event)
    await db
      .delete(liveDestinations)
      .where(and(eq(liveDestinations.id, destinationId), eq(liveDestinations.sessionId, sessionId)))
    const remaining = await db
      .select({ id: liveDestinations.id })
      .from(liveDestinations)
      .where(eq(liveDestinations.sessionId, sessionId))
    if (remaining.length === 0) await liveChatRelay.stop(sessionId)
    return { ok: true }
  }
}
