import { and, desc, eq, inArray } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { useDrizzle } from '#layers/BaseDB/server/utils/drizzle'
import { businessAccessService } from '#layers/BaseDB/server/services/business-access.service'
import { liveFanPages, liveSessions, socialMediaAccounts } from '#layers/BaseDB/db/schema'
import { resolveBusinessId, type LiveAuthContext } from '../utils/live-auth'
import {
  isValidHandle,
  normalizeFanSettings,
  parseFanSettings,
  serializeFanSettings,
  type FanPageSettings
} from '../utils/live-fan-settings'
import { summarizeStreamsByHandle, type PublicStream } from '../utils/live-archive'
import { buildPublicSocials, sortPlatformKeys, type PublicSocialLink } from '../utils/live-socials'
import { liveArchiveService } from './live-archive.service'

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

async function socialLinksByBusiness(businessIds: string[]): Promise<Map<string, PublicSocialLink[]>> {
  const byBusiness = new Map<string, PublicSocialLink[]>()
  const ids = [...new Set(businessIds)]
  if (ids.length === 0) return byBusiness
  const db = useDrizzle()
  const accounts = await db.select({
    businessId: socialMediaAccounts.businessId,
    platform: socialMediaAccounts.platform,
    accountId: socialMediaAccounts.accountId,
    accountName: socialMediaAccounts.accountName
  }).from(socialMediaAccounts)
    .where(and(inArray(socialMediaAccounts.businessId, ids), eq(socialMediaAccounts.isActive, true)))
    .all()
  const grouped = new Map<string, typeof accounts>()
  for (const account of accounts) {
    const list = grouped.get(account.businessId) ?? []
    list.push(account)
    grouped.set(account.businessId, list)
  }
  for (const [businessId, list] of grouped) {
    byBusiness.set(businessId, buildPublicSocials(list))
  }
  return byBusiness
}

function streamPlatformsByHandle(streams: PublicStream[]): Map<string, Set<string>> {
  const result = new Map<string, Set<string>>()
  for (const stream of streams) {
    const set = result.get(stream.handle) ?? new Set<string>()
    if (stream.platform && stream.platform !== 'custom') set.add(stream.platform)
    for (const destination of stream.destinations) {
      if (destination.platform && destination.platform !== 'custom') set.add(destination.platform)
    }
    result.set(stream.handle, set)
  }
  return result
}

export interface FanPageView {
  id: string
  businessId: string
  handle: string
  enabled: boolean
  settings: FanPageSettings
  createdAt: Date
  updatedAt: Date
}

function toView(row: typeof liveFanPages.$inferSelect): FanPageView {
  return {
    id: row.id,
    businessId: row.businessId,
    handle: row.handle,
    enabled: row.enabled,
    settings: parseFanSettings(row.settings),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  }
}

export const liveFanService = {
  /** Owner: get-or-create the fan page for a business. */
  async ensureForBusiness(auth: LiveAuthContext, businessIdInput: string | undefined, event?: H3Event) {
    const businessId = resolveBusinessId(auth, businessIdInput)
    await assertBusinessAccess(auth, businessId, event)
    const db = useDrizzle()
    const existing = await db.select().from(liveFanPages).where(eq(liveFanPages.businessId, businessId)).get()
    if (existing) return toView(existing)
    const now = new Date()
    const row = {
      id: crypto.randomUUID(),
      businessId,
      // Derived from the business id — owner can rename via update.
      handle: `business-${businessId.slice(0, 8).toLowerCase()}`,
      settings: serializeFanSettings({} as FanPageSettings),
      enabled: true,
      createdAt: now,
      updatedAt: now
    }
    try {
      await db.insert(liveFanPages).values(row)
    } catch {
      // Race with a concurrent create — re-read.
      const raced = await db.select().from(liveFanPages).where(eq(liveFanPages.businessId, businessId)).get()
      if (raced) return toView(raced)
      throw createError({ statusCode: 409, statusMessage: 'Fan page handle is already taken' })
    }
    return toView(row)
  },

  async update(auth: LiveAuthContext, businessIdInput: string | undefined, input: { handle?: string, settings?: unknown, enabled?: boolean }, event?: H3Event) {
    const businessId = resolveBusinessId(auth, businessIdInput)
    await assertBusinessAccess(auth, businessId, event)
    const db = useDrizzle()
    const current = await db.select().from(liveFanPages).where(eq(liveFanPages.businessId, businessId)).get()
    if (!current) throw createError({ statusCode: 404, statusMessage: 'Fan page not found — create it first' })
    const patch: Partial<typeof liveFanPages.$inferInsert> = { updatedAt: new Date() }
    if (input.handle !== undefined) {
      const handle = input.handle.trim().toLowerCase()
      if (!isValidHandle(handle)) throw createError({ statusCode: 400, statusMessage: 'Handle must be 2–40 lowercase letters, digits or hyphens' })
      if (handle !== current.handle) {
        const taken = await db.select({ id: liveFanPages.id }).from(liveFanPages).where(eq(liveFanPages.handle, handle)).get()
        if (taken) throw createError({ statusCode: 409, statusMessage: 'Handle is already taken' })
      }
      patch.handle = handle
    }
    if (input.settings !== undefined) {
      patch.settings = serializeFanSettings(normalizeFanSettings(input.settings))
    }
    if (input.enabled !== undefined) patch.enabled = input.enabled
    await db.update(liveFanPages).set(patch).where(eq(liveFanPages.id, current.id))
    const updated = await db.select().from(liveFanPages).where(eq(liveFanPages.id, current.id)).get()
    return toView(updated!)
  },

  /** Public: read a fan page by handle. No auth. */
  async getByHandle(handle: string) {
    const db = useDrizzle()
    const row = await db.select().from(liveFanPages).where(eq(liveFanPages.handle, handle)).get()
    if (!row || !row.enabled) throw createError({ statusCode: 404, statusMessage: 'Fan page not found' })
    return toView(row)
  },

  /** Public: is the owner currently live? Latest live session for the business. */
  async liveStatus(handle: string) {
    const page = await this.getByHandle(handle)
    const db = useDrizzle()
    const session = await db
      .select()
      .from(liveSessions)
      .where(eq(liveSessions.businessId, page.businessId))
      .orderBy(desc(liveSessions.createdAt))
      .limit(1)
      .get()
    return {
      handle: page.handle,
      live: session?.status === 'live',
      sessionId: session?.id ?? null,
      startedAt: session?.startedAt ?? null
    }
  },

  /** Public: active social accounts turned into safe public profile links. */
  async publicSocials(handle: string) {
    const page = await this.getByHandle(handle)
    const db = useDrizzle()
    const accounts = await db.select({
      platform: socialMediaAccounts.platform,
      accountId: socialMediaAccounts.accountId,
      accountName: socialMediaAccounts.accountName
    }).from(socialMediaAccounts)
      .where(and(eq(socialMediaAccounts.businessId, page.businessId), eq(socialMediaAccounts.isActive, true)))
      .all()
    return buildPublicSocials(accounts)
  },

  /** Public: every enabled fan page that set a stream location, with live flag. */
  async listOnMap() {
    const db = useDrizzle()
    const rows = await db.select().from(liveFanPages).where(eq(liveFanPages.enabled, true)).all()
    const located = rows
      .map(row => ({ row, settings: parseFanSettings(row.settings) }))
      .filter(entry => entry.settings.location !== null)
    if (located.length === 0) return []

    // Latest session per business wins; a page is live when that session is live.
    const sessions = await db.select().from(liveSessions).orderBy(desc(liveSessions.createdAt)).all()
    const latestByBusiness = new Map<string, typeof sessions[number]>()
    for (const session of sessions) {
      if (!latestByBusiness.has(session.businessId)) latestByBusiness.set(session.businessId, session)
    }

    const archiveStreams = await liveArchiveService.listPublicStreams({ limit: 200 })
    const archive = summarizeStreamsByHandle(archiveStreams)
    const socialsByBusiness = await socialLinksByBusiness(located.map(entry => entry.row.businessId))
    const streamPlatforms = streamPlatformsByHandle(archiveStreams)

    return located.map(({ row, settings }) => {
      const session = latestByBusiness.get(row.businessId)
      const summary = archive.get(row.handle)
      const platforms = sortPlatformKeys([
        ...(socialsByBusiness.get(row.businessId) ?? []).map(link => link.platform),
        ...(streamPlatforms.get(row.handle) ?? [])
      ])
      return {
        handle: row.handle,
        accent: settings.accent,
        message: settings.message,
        location: settings.location,
        live: session?.status === 'live',
        startedAt: session?.startedAt ?? null,
        streamCount: summary?.streamCount ?? 0,
        lastStreamAt: summary?.lastStreamAt ?? null,
        latestStream: summary?.latestStream ?? null,
        platforms,
        coverImage: summary?.latestStream?.thumbnailUrl ?? null
      }
    }).sort((a, b) => Number(b.live) - Number(a.live) || a.handle.localeCompare(b.handle))
  },

  /**
   * Public: directory of enabled streamer pages (fan pages) for exploring.
   * Includes live status and links to the public fan page and travel map.
   * Location is optional so streamers without a map pin still appear here.
   */
  async listPublicStreamers() {
    const db = useDrizzle()
    const rows = await db.select().from(liveFanPages).where(eq(liveFanPages.enabled, true)).all()
    if (rows.length === 0) return []

    const sessions = await db.select().from(liveSessions).orderBy(desc(liveSessions.createdAt)).all()
    const latestByBusiness = new Map<string, typeof sessions[number]>()
    for (const session of sessions) {
      if (!latestByBusiness.has(session.businessId)) latestByBusiness.set(session.businessId, session)
    }

    const archiveStreams = await liveArchiveService.listPublicStreams({ limit: 200 })
    const archive = summarizeStreamsByHandle(archiveStreams)
    const socialsByBusiness = await socialLinksByBusiness(rows.map(row => row.businessId))
    const streamPlatforms = streamPlatformsByHandle(archiveStreams)

    return rows.map((row) => {
      const settings = parseFanSettings(row.settings)
      const session = latestByBusiness.get(row.businessId)
      const summary = archive.get(row.handle)
      const platforms = sortPlatformKeys([
        ...(socialsByBusiness.get(row.businessId) ?? []).map(link => link.platform),
        ...(streamPlatforms.get(row.handle) ?? [])
      ])
      return {
        handle: row.handle,
        accent: settings.accent,
        message: settings.message,
        location: settings.location,
        live: session?.status === 'live',
        startedAt: session?.startedAt ?? null,
        streamCount: summary?.streamCount ?? 0,
        lastStreamAt: summary?.lastStreamAt ?? null,
        latestStream: summary?.latestStream ?? null,
        platforms,
        coverImage: summary?.latestStream?.thumbnailUrl ?? null,
        fanPagePath: `/f/${row.handle}`,
        travelPath: `/t/${row.handle}`
      }
    }).sort((a, b) => Number(b.live) - Number(a.live) || a.handle.localeCompare(b.handle))
  },

  async listForBusiness(auth: LiveAuthContext, businessIdInput: string | undefined, event?: H3Event) {
    const businessId = resolveBusinessId(auth, businessIdInput)
    await assertBusinessAccess(auth, businessId, event)
    const db = useDrizzle()
    const rows = await db.select().from(liveFanPages).where(and(eq(liveFanPages.businessId, businessId))).all()
    return rows.map(toView)
  }
}
