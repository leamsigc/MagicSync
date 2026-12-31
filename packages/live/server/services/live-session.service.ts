import { and, desc, eq, inArray } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { useDrizzle } from '#layers/BaseDB/server/utils/drizzle'
import { businessAccessService } from '#layers/BaseDB/server/services/business-access.service'
import { liveDestinations, liveFanPages, liveSessions, socialMediaAccounts } from '#layers/BaseDB/db/schema'
import { machineCanReach, machineTransition } from '#layers/BaseShared/shared/utils/state-machine'
import {
  LIVE_DESTINATION_STATES,
  liveDestinationMachine,
  liveSessionMachine,
} from '#layers/BaseDB/db/state-machines'
import { decryptKey } from '#layers/BaseAuth/server/utils/AuthHelpers'
import { encryptSecret } from '#layers/BaseDB/server/utils/publish-crypto'
import { resolveBusinessId, type LiveAuthContext } from '../utils/live-auth'
import {
  descriptionFromInput,
  locationFromMetadata,
  normalizePublicUrl,
  parseStreamLocation,
  platformWatchUrl,
  type StreamLocation,
} from '../utils/live-broadcast-urls'
import { parseFanSettings } from '../utils/live-fan-settings'
import {
  createFacebookLiveVideo,
  endFacebookLiveVideo,
  facebookWatchUrl,
  fetchFacebookLiveVideoDetails,
} from './facebook-live.service'
import {
  createYouTubeLive,
  endYouTubeLiveBroadcast,
  fetchYouTubeVideoDetails,
  youtubeWatchUrl,
} from './youtube-live.service'
import {
  createTwitchLive,
  fetchTwitchChannel,
  fetchTwitchLatestArchive,
  twitchChannelUrl,
} from './twitch-live.service'
import { liveChatRelay } from './live-chat-relay.service'

export type LivePlatform = 'facebook' | 'youtube' | 'instagram' | 'tiktok' | 'twitch' | 'kick' | 'custom'

export interface CreateLiveSessionInput {
  businessId?: string
  title: string
  description?: string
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
  /** Optional public watch/recording links (required for manual platforms). */
  watchUrl?: string
  recordingUrl?: string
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

/**
 * Resolves where a session was broadcast from: an explicit snapshot already
 * on the row, then app metadata (`{ lat, lng, label }`), then the streamer's
 * fan-page location setting.
 */
async function resolveSessionLocation(
  session: typeof liveSessions.$inferSelect
): Promise<StreamLocation | null> {
  const existing = parseStreamLocation({
    lat: session.locationLat,
    lng: session.locationLng,
    label: session.locationLabel ?? ''
  })
  if (existing) return existing
  const fromMetadata = locationFromMetadata(session.metadata)
  if (fromMetadata) return fromMetadata
  const db = useDrizzle()
  const fanPage = await db
    .select()
    .from(liveFanPages)
    .where(eq(liveFanPages.businessId, session.businessId))
    .get()
  if (!fanPage) return null
  return parseStreamLocation(parseFanSettings(fanPage.settings).location)
}

/**
 * Tells each platform that created a live video/broadcast that the stream
 * ended, then saves the public watch URL and the recording (VOD) URL. Best
 * effort: a platform error (expired token, already ended) is logged and never
 * blocks the cloud session from ending. Twitch has no live object to end —
 * closing RTMP ends it — so only its channel/archive links are captured.
 */
async function endPlatformLiveVideos(
  rows: Array<typeof liveDestinations.$inferSelect>,
  endedAt: Date = new Date()
) {
  if (rows.length === 0) return
  const db = useDrizzle()
  for (const destination of rows) {
    if (!['facebook', 'youtube', 'twitch'].includes(destination.platform)) continue
    if (!destination.socialAccountId) continue
    const account = await db
      .select()
      .from(socialMediaAccounts)
      .where(eq(socialMediaAccounts.id, destination.socialAccountId))
      .get()
      .catch(() => undefined)
    if (!account) continue
    let token: string | null = null
    try {
      token = await decryptKey(account.accessTokenEncrypted || account.accessToken)
    }
    catch {
      token = null
    }
    if (!token) {
      console.warn(`[live] cannot end ${destination.platform} live ${destination.liveVideoId ?? ''}: account token unavailable`)
      continue
    }

    const patch: Partial<typeof liveDestinations.$inferInsert> = {}
    try {
      if (destination.platform === 'facebook' && destination.liveVideoId) {
        let ended = false
        try {
          await endFacebookLiveVideo({ accessToken: token, liveVideoId: destination.liveVideoId })
          ended = true
        }
        catch (error) {
          console.warn(
            `[live] failed to end facebook live ${destination.liveVideoId}:`,
            error instanceof Error ? error.message : error
          )
        }
        const details = await fetchFacebookLiveVideoDetails({
          accessToken: token,
          liveVideoId: destination.liveVideoId
        })
        if (details) {
          patch.watchUrl = details.watchUrl
          if (details.title && !destination.title) patch.title = details.title
          if (details.description && !destination.description) patch.description = details.description
          if (details.thumbnailUrl) patch.thumbnailUrl = details.thumbnailUrl
          // The live video becomes a replay once Facebook finishes processing.
          // Do not record a VOD link while it is still live or failed.
          const stillLive = details.videoStatus === 'live'
          const failed = details.videoStatus === 'error'
          if ((ended || !stillLive) && !stillLive && !failed) {
            patch.recordingUrl = details.watchUrl
          }
        }
      }
      else if (destination.platform === 'youtube' && destination.liveVideoId) {
        let deleted = false
        try {
          const result = await endYouTubeLiveBroadcast({
            accessToken: token,
            broadcastId: destination.liveVideoId
          })
          deleted = result.deleted
        }
        catch (error) {
          console.warn(
            `[live] failed to end youtube broadcast ${destination.liveVideoId}:`,
            error instanceof Error ? error.message : error
          )
        }
        if (deleted) {
          // A broadcast that never started was removed: no public URL exists.
          patch.watchUrl = null
          patch.recordingUrl = null
        }
        else {
          const details = await fetchYouTubeVideoDetails({
            accessToken: token,
            videoId: destination.liveVideoId
          })
          if (details) {
            if (details.title && !destination.title) patch.title = details.title
            if (details.description && !destination.description) patch.description = details.description
            if (details.thumbnailUrl) patch.thumbnailUrl = details.thumbnailUrl
          }
          const failed = details?.uploadStatus === 'failed'
            || details?.uploadStatus === 'rejected'
            || details?.uploadStatus === 'deleted'
          patch.watchUrl = youtubeWatchUrl(destination.liveVideoId)
          if (!failed) patch.recordingUrl = youtubeWatchUrl(destination.liveVideoId)
        }
      }
      else if (destination.platform === 'twitch') {
        if (!destination.watchUrl) {
          const channel = await fetchTwitchChannel({
            accessToken: token,
            broadcasterId: account.accountId,
            clientId: process.env.NUXT_TWITCH_CLIENT_ID
          })
          patch.watchUrl = channel
            ? twitchChannelUrl(channel.login)
            : platformWatchUrl('twitch', { accountName: account.accountName })
        }
        const archive = await fetchTwitchLatestArchive({
          accessToken: token,
          broadcasterId: account.accountId,
          clientId: process.env.NUXT_TWITCH_CLIENT_ID,
          since: destination.createdAt
        })
        if (archive) {
          patch.recordingUrl = archive.url
          if (archive.thumbnailUrl) patch.thumbnailUrl = archive.thumbnailUrl
          if (archive.title && !destination.title) patch.title = archive.title
        }
      }
    }
    catch (error) {
      console.warn(
        `[live] failed to capture ${destination.platform} archive links:`,
        error instanceof Error ? error.message : error
      )
    }

    patch.endedAt = endedAt
    patch.updatedAt = new Date()
    if (Object.keys(patch).length > 0) {
      await db
        .update(liveDestinations)
        .set(patch)
        .where(eq(liveDestinations.id, destination.id))
        .catch(() => undefined)
    }
  }
}

/** Max platform lookups per owner request when backfilling old sessions. */
const ARCHIVE_BACKFILL_LIMIT = 5

function needsArchiveBackfill(destination: typeof liveDestinations.$inferSelect): boolean {
  return destination.status === 'ended'
    && !destination.watchUrl
    && !destination.recordingUrl
    && ['facebook', 'youtube', 'twitch'].includes(destination.platform)
    && Boolean(destination.socialAccountId)
}

/**
 * Fills watch/recording links for sessions that ended before links were saved
 * (or whose platform lookup failed at end time). Owner-triggered only (list /
 * get), bounded and best-effort so a slow platform never blocks the dashboard.
 */
async function backfillArchiveLinks(
  pairs: Array<{
    session: typeof liveSessions.$inferSelect
    destination: typeof liveDestinations.$inferSelect
  }>
): Promise<number> {
  const db = useDrizzle()
  let updated = 0
  for (const { session, destination } of pairs.slice(0, ARCHIVE_BACKFILL_LIMIT)) {
    if (session.status !== 'ended' || !needsArchiveBackfill(destination)) continue
    if (!destination.socialAccountId) continue
    const account = await db
      .select()
      .from(socialMediaAccounts)
      .where(eq(socialMediaAccounts.id, destination.socialAccountId))
      .get()
      .catch(() => undefined)
    if (!account) continue
    let token: string | null = null
    try {
      token = await decryptKey(account.accessTokenEncrypted || account.accessToken)
    }
    catch {
      token = null
    }
    if (!token) continue

    const patch: Partial<typeof liveDestinations.$inferInsert> = {}
    try {
      if (destination.platform === 'facebook' && destination.liveVideoId) {
        const details = await fetchFacebookLiveVideoDetails({
          accessToken: token,
          liveVideoId: destination.liveVideoId
        })
        if (details && details.videoStatus !== 'live' && details.videoStatus !== 'error') {
          patch.watchUrl = details.watchUrl
          patch.recordingUrl = details.watchUrl
          if (details.thumbnailUrl) patch.thumbnailUrl = details.thumbnailUrl
          if (details.title && !destination.title) patch.title = details.title
          if (details.description && !destination.description) patch.description = details.description
        }
      }
      else if (destination.platform === 'youtube' && destination.liveVideoId) {
        const details = await fetchYouTubeVideoDetails({
          accessToken: token,
          videoId: destination.liveVideoId
        })
        // A broadcast that never started was deleted; videos.list returns no
        // item for it, so only link a recording when the video still exists.
        const failed = !details
          || details.uploadStatus === 'failed'
          || details.uploadStatus === 'rejected'
          || details.uploadStatus === 'deleted'
        if (!failed) {
          patch.watchUrl = youtubeWatchUrl(destination.liveVideoId)
          patch.recordingUrl = youtubeWatchUrl(destination.liveVideoId)
          if (details.thumbnailUrl) patch.thumbnailUrl = details.thumbnailUrl
          if (details.title && !destination.title) patch.title = details.title
          if (details.description && !destination.description) patch.description = details.description
        }
      }
      else if (destination.platform === 'twitch') {
        const channel = await fetchTwitchChannel({
          accessToken: token,
          broadcasterId: account.accountId,
          clientId: process.env.NUXT_TWITCH_CLIENT_ID
        })
        const channelUrl = channel
          ? twitchChannelUrl(channel.login)
          : platformWatchUrl('twitch', { accountName: account.accountName })
        if (channelUrl) patch.watchUrl = channelUrl
        const archive = await fetchTwitchLatestArchive({
          accessToken: token,
          broadcasterId: account.accountId,
          clientId: process.env.NUXT_TWITCH_CLIENT_ID,
          since: destination.createdAt
        })
        // Only attach an archive created around this session's time so a
        // newer Twitch stream is never linked to an old session.
        const created = archive?.createdAt?.getTime()
        const matchesSession = created != null
          && Math.abs(created - destination.createdAt.getTime()) <= 12 * 60 * 60 * 1000
        if (archive && matchesSession) {
          patch.recordingUrl = archive.url
          if (archive.thumbnailUrl) patch.thumbnailUrl = archive.thumbnailUrl
          if (archive.title && !destination.title) patch.title = archive.title
        }
      }
    }
    catch {
      continue
    }
    if (Object.keys(patch).length > 0) {
      await db
        .update(liveDestinations)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(liveDestinations.id, destination.id))
        .catch(() => undefined)
      updated += 1
    }
  }
  return updated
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
      title: (input.title ?? '').trim().slice(0, 200) || 'Live production',
      description: descriptionFromInput({ description: input.description, metadata: input.metadata }),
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
    const sessions = await db
      .select()
      .from(liveSessions)
      .where(eq(liveSessions.businessId, businessId))
      .orderBy(desc(liveSessions.createdAt))
    if (sessions.length === 0) return []
    let destinations = await db
      .select()
      .from(liveDestinations)
      .where(inArray(liveDestinations.sessionId, sessions.map(session => session.id)))
    const sessionById = new Map(sessions.map(session => [session.id, session]))
    const backfillPairs = destinations
      .filter(destination => needsArchiveBackfill(destination))
      .map(destination => ({
        session: sessionById.get(destination.sessionId)!,
        destination
      }))
    if (backfillPairs.length > 0) {
      const updated = await backfillArchiveLinks(backfillPairs)
      if (updated > 0) {
        destinations = await db
          .select()
          .from(liveDestinations)
          .where(inArray(liveDestinations.sessionId, sessions.map(session => session.id)))
      }
    }
    const bySession = new Map<string, Array<typeof liveDestinations.$inferSelect>>()
    for (const destination of destinations) {
      const list = bySession.get(destination.sessionId) ?? []
      list.push(destination)
      bySession.set(destination.sessionId, list)
    }
    return sessions.map(session => ({
      ...session,
      destinations: (bySession.get(session.id) ?? []).map(sanitizeDestination)
    }))
  },

  async get(auth: LiveAuthContext, id: string, event?: H3Event) {
    const db = useDrizzle()
    const session = await loadSession(id)
    await assertBusinessAccess(auth, session.businessId, event)
    let destinations = await db
      .select()
      .from(liveDestinations)
      .where(eq(liveDestinations.sessionId, id))
      .orderBy(desc(liveDestinations.createdAt))
    const backfillPairs = destinations
      .filter(destination => needsArchiveBackfill(destination))
      .map(destination => ({ session, destination }))
    if (backfillPairs.length > 0) {
      const updated = await backfillArchiveLinks(backfillPairs)
      if (updated > 0) {
        destinations = await db
          .select()
          .from(liveDestinations)
          .where(eq(liveDestinations.sessionId, id))
          .orderBy(desc(liveDestinations.createdAt))
      }
    }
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
    // Snapshot the broadcast location when the stream goes live so later
    // fan-page changes never move a past stream on the map.
    const location = await resolveSessionLocation(session)
    const locationPatch = location && session.locationLat == null
      ? { locationLat: location.lat, locationLng: location.lng, locationLabel: location.label || null }
      : {}
    await db
      .update(liveSessions)
      .set({ status: start.to, startedAt: session.startedAt ?? now, updatedAt: now, ...locationPatch })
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
    // Capture the stream's location if it was not available at start (for
    // example a fan page location added while the stream was running).
    const location = await resolveSessionLocation(session)
    const locationPatch = location && session.locationLat == null
      ? { locationLat: location.lat, locationLng: location.lng, locationLabel: location.label || null }
      : {}
    await db
      .update(liveSessions)
      .set({ status: end.to, endedAt: now, updatedAt: now, ...locationPatch })
      .where(eq(liveSessions.id, id))
    const endable = LIVE_DESTINATION_STATES.filter(from => machineCanReach(liveDestinationMachine, from, 'ended'))
    await db
      .update(liveDestinations)
      .set({ status: 'ended', endedAt: now, updatedAt: now })
      .where(and(eq(liveDestinations.sessionId, id), inArray(liveDestinations.status, endable)))
    await liveChatRelay.stop(id)
    // Close any platform live video/broadcast this session created so
    // Facebook/YouTube show the stream as ended immediately, not only after
    // their own disconnect timeout. Also save the public watch and recording
    // URLs for the archive.
    const destinations = await db
      .select()
      .from(liveDestinations)
      .where(eq(liveDestinations.sessionId, id))
    await endPlatformLiveVideos(destinations, now)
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
    let watchUrl: string | null = normalizePublicUrl(input.watchUrl)
    let recordingUrl: string | null = normalizePublicUrl(input.recordingUrl)
    const broadcastTitle = (input.title ?? '').trim().slice(0, 200) || session.title
    const broadcastDescription = (input.description ?? '').trim().slice(0, 5000) || session.description || null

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
      watchUrl = watchUrl ?? facebookWatchUrl(live.liveVideoId)
    }
    else if (input.platform === 'youtube') {
      if (!input.socialAccountId) {
        throw createError({ statusCode: 400, statusMessage: 'socialAccountId is required for YouTube' })
      }
      const account = await db
        .select()
        .from(socialMediaAccounts)
        .where(and(
          eq(socialMediaAccounts.id, input.socialAccountId),
          eq(socialMediaAccounts.businessId, session.businessId),
          eq(socialMediaAccounts.platform, 'youtube')
        ))
        .get()
      if (!account) {
        throw createError({ statusCode: 404, statusMessage: 'YouTube account not connected for this business' })
      }
      const token = await decryptKey(account.accessTokenEncrypted || account.accessToken)
      if (!token) {
        throw createError({ statusCode: 409, statusMessage: 'YouTube token unavailable; reconnect the account' })
      }
      const live = await createYouTubeLive({
        accessToken: token,
        title: input.title || session.title,
        description: input.description
      })
      rtmpUrl = live.rtmpUrl
      streamKey = live.streamKey
      liveVideoId = live.liveVideoId
      accountName = account.accountName
      socialAccountId = account.id
      watchUrl = watchUrl ?? youtubeWatchUrl(live.liveVideoId)
    }
    else if (input.platform === 'twitch') {
      if (!input.socialAccountId) {
        throw createError({ statusCode: 400, statusMessage: 'socialAccountId is required for Twitch' })
      }
      const account = await db
        .select()
        .from(socialMediaAccounts)
        .where(and(
          eq(socialMediaAccounts.id, input.socialAccountId),
          eq(socialMediaAccounts.businessId, session.businessId),
          eq(socialMediaAccounts.platform, 'twitch')
        ))
        .get()
      if (!account) {
        throw createError({ statusCode: 404, statusMessage: 'Twitch account not connected for this business' })
      }
      const token = await decryptKey(account.accessTokenEncrypted || account.accessToken)
      if (!token) {
        throw createError({ statusCode: 409, statusMessage: 'Twitch token unavailable; reconnect the account' })
      }
      const live = await createTwitchLive({
        accessToken: token,
        broadcasterId: account.accountId,
        clientId: process.env.NUXT_TWITCH_CLIENT_ID
      })
      rtmpUrl = live.rtmpUrl
      streamKey = live.streamKey
      liveVideoId = null
      accountName = account.accountName
      socialAccountId = account.id
      if (!watchUrl) {
        const channel = await fetchTwitchChannel({
          accessToken: token,
          broadcasterId: account.accountId,
          clientId: process.env.NUXT_TWITCH_CLIENT_ID
        }).catch(() => null)
        watchUrl = channel
          ? twitchChannelUrl(channel.login)
          : platformWatchUrl('twitch', { accountName: account.accountName })
      }
    }
    else if (['kick', 'tiktok', 'instagram'].includes(input.platform)) {
      if (!rtmpUrl || !streamKey) {
        throw createError({
          statusCode: 400,
          statusMessage: `${input.platform} does not support automatic live creation; pass the rtmpUrl and streamKey from the platform dashboard.`
        })
      }
      if (input.socialAccountId) {
        const account = await db
          .select()
          .from(socialMediaAccounts)
          .where(and(
            eq(socialMediaAccounts.id, input.socialAccountId),
            eq(socialMediaAccounts.businessId, session.businessId),
            eq(socialMediaAccounts.platform, input.platform)
          ))
          .get()
        if (!account) {
          throw createError({ statusCode: 404, statusMessage: `${input.platform} account not connected for this business` })
        }
        accountName = account.accountName
        socialAccountId = account.id
      }
      watchUrl = watchUrl ?? platformWatchUrl(input.platform, { accountName })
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
      title: broadcastTitle,
      description: broadcastDescription,
      watchUrl,
      recordingUrl,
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
    const target = await db
      .select()
      .from(liveDestinations)
      .where(and(eq(liveDestinations.id, destinationId), eq(liveDestinations.sessionId, sessionId)))
      .get()
    await db
      .delete(liveDestinations)
      .where(and(eq(liveDestinations.id, destinationId), eq(liveDestinations.sessionId, sessionId)))
    const remaining = await db
      .select({ id: liveDestinations.id })
      .from(liveDestinations)
      .where(eq(liveDestinations.sessionId, sessionId))
    if (remaining.length === 0) await liveChatRelay.stop(sessionId)
    if (target && session.status === 'live') await endPlatformLiveVideos([target], new Date())
    return { ok: true }
  }
}
