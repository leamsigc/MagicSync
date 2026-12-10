import { and, eq, gt } from 'drizzle-orm'
import { useDrizzle } from '#layers/BaseDB/server/utils/drizzle'
import { liveOverlayTokens, liveSessions } from '#layers/BaseDB/db/schema'

/**
 * Opaque, expiring tokens for the public OBS chat overlay. The overlay routes
 * are outside /api and carry no session; the token is the only credential.
 */
export const liveOverlayService = {
  async createToken(sessionId: string, ttlHours = 12) {
    const db = useDrizzle()
    const now = new Date()
    const expiresAt = new Date(now.getTime() + Math.max(1, ttlHours) * 60 * 60 * 1000)
    const token = `${crypto.randomUUID().replace(/-/g, '')}${crypto.randomUUID().replace(/-/g, '')}`
    await db.insert(liveOverlayTokens).values({
      id: crypto.randomUUID(),
      sessionId,
      token,
      expiresAt,
      createdAt: now
    })
    return { token, expiresAt }
  },

  async resolve(token: string) {
    if (!token || token.length < 16) return null
    const db = useDrizzle()
    const row = await db
      .select()
      .from(liveOverlayTokens)
      .where(and(eq(liveOverlayTokens.token, token), gt(liveOverlayTokens.expiresAt, new Date())))
      .get()
    if (!row) return null
    const session = await db
      .select()
      .from(liveSessions)
      .where(eq(liveSessions.id, row.sessionId))
      .get()
    if (!session) return null
    return { token: row, session }
  }
}
