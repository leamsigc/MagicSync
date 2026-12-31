import { and, desc, eq, inArray } from 'drizzle-orm'
import { useDrizzle } from '#layers/BaseDB/server/utils/drizzle'
import { liveDestinations, liveFanPages, liveSessions } from '#layers/BaseDB/db/schema'
import { buildPublicStream, type PublicStream } from '../utils/live-archive'

/**
 * Public archive queries: every broadcast a streamer ran through MagicSync
 * Live with a public platform URL (live page and/or recording), its title,
 * description and map location snapshot.
 */
export const liveArchiveService = {
  async listPublicStreams(options: { handle?: string, limit?: number } = {}): Promise<PublicStream[]> {
    const db = useDrizzle()
    const limit = Math.min(Math.max(options.limit ?? 100, 1), 200)
    const handle = options.handle?.trim().toLowerCase()

    const pages = handle
      ? await db
        .select()
        .from(liveFanPages)
        .where(and(eq(liveFanPages.enabled, true), eq(liveFanPages.handle, handle)))
        .all()
      : await db
        .select()
        .from(liveFanPages)
        .where(eq(liveFanPages.enabled, true))
        .all()
    if (pages.length === 0) return []
    const pageByBusiness = new Map(pages.map(page => [page.businessId, page]))
    const businessIds = [...pageByBusiness.keys()]

    const sessionRows = await db
      .select()
      .from(liveSessions)
      .where(inArray(liveSessions.businessId, businessIds))
      .orderBy(desc(liveSessions.startedAt), desc(liveSessions.createdAt))
      .all()
    const liveOrEnded = sessionRows.filter(session => session.status === 'live' || session.status === 'ended')
    if (liveOrEnded.length === 0) return []

    const destinationRows = await db
      .select()
      .from(liveDestinations)
      .where(inArray(liveDestinations.sessionId, liveOrEnded.map(session => session.id)))
      .all()
    const bySession = new Map<string, typeof destinationRows>()
    for (const destination of destinationRows) {
      const list = bySession.get(destination.sessionId) ?? []
      list.push(destination)
      bySession.set(destination.sessionId, list)
    }

    const streams: PublicStream[] = []
    for (const session of liveOrEnded) {
      const page = pageByBusiness.get(session.businessId)
      if (!page) continue
      const stream = buildPublicStream({
        session,
        destinations: bySession.get(session.id) ?? [],
        handle: page.handle
      })
      if (stream) streams.push(stream)
    }
    streams.sort((a, b) => {
      const liveDiff = Number(b.live) - Number(a.live)
      if (liveDiff !== 0) return liveDiff
      return (b.startedAt?.getTime() ?? 0) - (a.startedAt?.getTime() ?? 0)
    })
    return streams.slice(0, limit)
  }
}
