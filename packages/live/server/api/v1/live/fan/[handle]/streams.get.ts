import { liveArchiveService } from '#layers/BaseLive/server/services/live-archive.service'
import { liveFanService } from '#layers/BaseLive/server/services/live-fan.service'

/** Public: live + past broadcasts for one streamer (404 when page is hidden). */
export default defineEventHandler(async (event) => {
  const handle = getRouterParam(event, 'handle')
  if (!handle) throw createError({ statusCode: 400, statusMessage: 'Handle is required' })
  // Ensures the fan page exists and is enabled.
  const page = await liveFanService.getByHandle(handle)
  return liveArchiveService.listPublicStreams({ handle: page.handle, limit: 50 })
})
