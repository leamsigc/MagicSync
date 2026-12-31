import { and, desc, eq, isNull } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { useDrizzle } from '#layers/BaseDB/server/utils/drizzle'
import { businessAccessService } from '#layers/BaseDB/server/services/business-access.service'
import { liveMonitorLayouts, liveRemoteKeys } from '#layers/BaseDB/db/schema'
import { resolveBusinessId, type LiveAuthContext } from '../utils/live-auth'
import { hashStreamerKey, randomHex } from '../utils/live-remote-protocol'
import { decryptSecret, encryptSecret } from '#layers/BaseDB/server/utils/publish-crypto'

async function assertBusinessAccess(auth: LiveAuthContext, businessId: string, event?: H3Event) {
  if (auth.businessId && auth.businessId !== businessId) {
    throw createError({ statusCode: 403, statusMessage: 'API key is not scoped to this business' })
  }
  const access = await businessAccessService.resolve(auth.userId, businessId, event)
  if (!access.success || !access.data) throw createError({ statusCode: 404, statusMessage: 'Business not found' })
  return access.data
}

/**
 * Remote-control key management + monitor layouts.
 *
 * Only the SHA-256 hash of a streamer key is stored; the raw key is
 * returned exactly once at creation (the app dials out with `?key=`).
 */
export const liveRemoteService = {
  async createKey(auth: LiveAuthContext, businessIdInput: string | undefined, deviceId: string, event?: H3Event) {
    const businessId = resolveBusinessId(auth, businessIdInput)
    await assertBusinessAccess(auth, businessId, event)
    if (!deviceId?.trim()) throw createError({ statusCode: 400, statusMessage: 'deviceId is required' })
    const db = useDrizzle()
    const rawKey = randomHex(32)
    const now = new Date()
    const row = {
      id: crypto.randomUUID(),
      businessId,
      deviceId: deviceId.trim(),
      keyHash: hashStreamerKey(rawKey),
      keyEncrypted: encryptSecret(rawKey),
      createdAt: now,
      expiresAt: null,
      revokedAt: null,
      lastUsedAt: null
    }
    await db.insert(liveRemoteKeys).values(row)
    return { id: row.id, businessId, deviceId: row.deviceId, key: rawKey, createdAt: now }
  },

  async listKeys(auth: LiveAuthContext, businessIdInput: string | undefined, event?: H3Event) {
    const businessId = resolveBusinessId(auth, businessIdInput)
    await assertBusinessAccess(auth, businessId, event)
    const db = useDrizzle()
    const rows = await db.select().from(liveRemoteKeys)
      .where(eq(liveRemoteKeys.businessId, businessId))
      .orderBy(desc(liveRemoteKeys.createdAt)).all()
    return rows.map(({ keyHash: _hash, keyEncrypted: _enc, ...safe }) => safe)
  },

  async revokeKey(auth: LiveAuthContext, keyId: string, event?: H3Event) {
    const db = useDrizzle()
    const row = await db.select().from(liveRemoteKeys).where(eq(liveRemoteKeys.id, keyId)).get()
    if (!row) throw createError({ statusCode: 404, statusMessage: 'Remote key not found' })
    await assertBusinessAccess(auth, row.businessId, event)
    await db.update(liveRemoteKeys).set({ revokedAt: new Date() }).where(eq(liveRemoteKeys.id, keyId))
    return { id: keyId, revoked: true }
  },

  /** WebSocket handshake lookup by raw key hash. Returns null when unknown/revoked/expired. */
  async findByKeyHash(keyHash: string) {
    const db = useDrizzle()
    const row = await db.select().from(liveRemoteKeys)
      .where(and(eq(liveRemoteKeys.keyHash, keyHash), isNull(liveRemoteKeys.revokedAt)))
      .get()
    if (!row) return null
    if (row.expiresAt && row.expiresAt.getTime() < Date.now()) return null
    return row
  },

  /** Decrypt the raw key for one handshake verification. Callers must not retain it. */
  revealKey(keyId: string): Promise<string | null> {
    return useDrizzle().select({ keyEncrypted: liveRemoteKeys.keyEncrypted }).from(liveRemoteKeys).where(eq(liveRemoteKeys.id, keyId)).get()
      .then(row => row ? decryptSecret(row.keyEncrypted) : null)
  },

  async markUsed(keyId: string) {
    const db = useDrizzle()
    await db.update(liveRemoteKeys).set({ lastUsedAt: new Date() }).where(eq(liveRemoteKeys.id, keyId))
  },

  async getLayout(auth: LiveAuthContext, businessIdInput: string | undefined, event?: H3Event) {
    const businessId = resolveBusinessId(auth, businessIdInput)
    await assertBusinessAccess(auth, businessId, event)
    const db = useDrizzle()
    const row = await db.select().from(liveMonitorLayouts)
      .where(and(eq(liveMonitorLayouts.businessId, businessId), eq(liveMonitorLayouts.userId, auth.userId)))
      .get()
    if (!row) return null
    try { return JSON.parse(row.layout) as Record<string, unknown> } catch { return null }
  },

  async saveLayout(auth: LiveAuthContext, businessIdInput: string | undefined, layout: unknown, event?: H3Event) {
    const businessId = resolveBusinessId(auth, businessIdInput)
    await assertBusinessAccess(auth, businessId, event)
    if (!layout || typeof layout !== 'object') throw createError({ statusCode: 400, statusMessage: 'layout must be an object' })
    const db = useDrizzle()
    await db.insert(liveMonitorLayouts).values({
      businessId,
      userId: auth.userId,
      layout: JSON.stringify(layout),
      updatedAt: new Date()
    }).onConflictDoUpdate({
      target: [liveMonitorLayouts.businessId, liveMonitorLayouts.userId],
      set: { layout: JSON.stringify(layout), updatedAt: new Date() }
    })
    return layout
  }
}
