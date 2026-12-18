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
import { isSupportedRelayPlatform } from '../utils/platform'
import { createFacebookLiveVideo } from './facebook-live.service'
import { createYouTubeLiveVideo } from './youtube-live.service'
import { createTikTokLiveVideo } from './tiktok-live.service'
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

interface ResolvedDestination {
  rtmpUrl: string
  streamKey: string
  liveVideoId: string | null
  accountName: string | null
  socialAccountId: string | null
}

type LiveSessionRow = typeof liveSessions.$inferSelect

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

async function loadConnectedAccount(session: LiveSessionRow, platform: 'facebook' | 'youtube' | 'tiktok', socialAccountId: string | undefined) {
  if (!socialAccountId) {
    throw createError({ statusCode: 400, statusMessage: `socialAccountId is required for ${platform}` })
  }
  const db = useDrizzle()
  const account = await db
    .select()
    .from(socialMediaAccounts)
    .where(and(
      eq(socialMediaAccounts.id, socialAccountId),
      eq(socialMediaAccounts.businessId, session.businessId),
      eq(socialMediaAccounts.platform, platform)
    ))
    .get()
  if (!account) {
    throw createError({ statusCode: 404, statusMessage: `${platform} account not connected for this business` })
  }
  const token = await decryptKey(account.accessTokenEncrypted || account.accessToken)
  if (!token) {
    throw createError({ statusCode: 409, statusMessage: `${platform} token unavailable; reconnect the account` })
  }
  return { account, token }
}

async function resolveFacebookDestination(session: LiveSessionRow, input: AddDestinationInput): Promise<ResolvedDestination> {
  const { account, token } = await loadConnectedAccount(session, 'facebook', input.socialAccountId)
  const live = await createFacebookLiveVideo({
    accessToken: token,
    pageId: account.accountId,
    title: input.title || session.title,
    description: input.description
  })
  return { rtmpUrl: live.rtmpUrl, streamKey: live.streamKey, liveVideoId: live.liveVideoId, accountName: account.accountName, socialAccountId: account.id }
}

async function resolveYouTubeDestination(session: LiveSessionRow, input: AddDestinationInput): Promise<ResolvedDestination> {
  const { account, token } = await loadConnectedAccount(session, 'youtube', input.socialAccountId)
  const live = await createYouTubeLiveVideo({
    accessToken: token,
    title: input.title || session.title,
    description: input.description
  })
  return { rtmpUrl: live.rtmpUrl, streamKey: live.streamKey, liveVideoId: live.liveVideoId, accountName: account.accountName, socialAccountId: account.id }
}

async function resolveTikTokDestination(session: LiveSessionRow, input: AddDestinationInput): Promise<ResolvedDestination> {
  const { account, token } = await loadConnectedAccount(session, 'tiktok', input.socialAccountId)
  const live = await createTikTokLiveVideo({
    accessToken: token,
    title: input.title || session.title,
    description: input.description
  })
  return { rtmpUrl: live.rtmpUrl, streamKey: live.streamKey, liveVideoId: live.liveVideoId, accountName: account.accountName, socialAccountId: account.id }
}

function resolveCustomDestination(input: AddDestinationInput): ResolvedDestination {
  const rtmpUrl = typeof input.rtmpUrl === 'string' ? input.rtmpUrl.trim() : ''
  const streamKey = typeof input.streamKey === 'string' ? input.streamKey.trim() : ''
  if (!rtmpUrl || !streamKey) {
    throw createError({ statusCode: 400, statusMessage: 'rtmpUrl and streamKey are required for a custom destination' })
  }
  const accountName = typeof input.accountName === 'string' ? input.accountName.trim() : ''
  return { rtmpUrl, streamKey, liveVideoId: null, accountName: accountName || null, socialAccountId: null }
}

async function resolveDestinationInput(session: LiveSessionRow, input: AddDestinationInput): Promise<ResolvedDestination> {
  if (input.platform === 'facebook') return resolveFacebookDestination(session, input)
  if (input.platform === 'youtube') return resolveYouTubeDestination(session, input)
  if (input.platform === 'tiktok') return resolveTikTokDestination(session, input)
  if (input.platform === 'custom') return resolveCustomDestination(input)
  throw createError({ statusCode: 501, statusMessage: `${input.platform} live video creation is not implemented yet; use a custom RTMPS destination` })
}

function assertSessionNotEnded(session: LiveSessionRow): void {
  if (session.status === 'ended') {
    throw createError({ statusCode: 409, statusMessage: 'Cannot add a destination to an ended session' })
  }
}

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
    const title = typeof input.title === 'string' ? input.title.trim() : ''
    await db.insert(liveSessions).values({
      id,
      businessId,
      userId: auth.userId,
      title: title || 'Live production',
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
    assertSessionNotEnded(session)

    const destination = await resolveDestinationInput(session, input)
    if (!destination.streamKey) {
      throw createError({ statusCode: 400, statusMessage: 'A stream key is required' })
    }

    const now = new Date()
    const id = crypto.randomUUID()
    await db.insert(liveDestinations).values({
      id,
      sessionId,
      platform: input.platform,
      socialAccountId: destination.socialAccountId,
      accountName: destination.accountName,
      liveVideoId: destination.liveVideoId,
      rtmpUrl: destination.rtmpUrl,
      streamKeyEncrypted: encryptSecret(destination.streamKey),
      status: 'ready',
      createdAt: now,
      updatedAt: now
    })

    if (session.status === 'live' && isSupportedRelayPlatform(input.platform)) {
      await liveChatRelay.start(sessionId)
    }

    const row = await db.select().from(liveDestinations).where(eq(liveDestinations.id, id)).get()
    return {
      destination: row ? sanitizeDestination(row) : null,
      ingest: { rtmpUrl: destination.rtmpUrl, streamKey: destination.streamKey }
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
    if (session.status === 'live') await liveChatRelay.refresh(sessionId)
    else if (remaining.length === 0) await liveChatRelay.stop(sessionId)
    return { ok: true }
  }
}
