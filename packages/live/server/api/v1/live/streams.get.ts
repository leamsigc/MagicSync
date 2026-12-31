import { liveArchiveService } from '#layers/BaseLive/server/services/live-archive.service'

/**
 * Public archive of MagicSync Live broadcasts: current live streams and past
 * recordings with platform watch/recording URLs, title, description and the
 * map location snapshot. Optional `?handle=` filters to one streamer.
 */
export default defineEventHandler(async (event) => {
  const query = getQuery(event) as { handle?: string, limit?: string }
  const limit = query.limit ? Number(query.limit) : undefined
  return liveArchiveService.listPublicStreams({
    handle: typeof query.handle === 'string' ? query.handle : undefined,
    limit: Number.isFinite(limit) ? limit : undefined
  })
})
