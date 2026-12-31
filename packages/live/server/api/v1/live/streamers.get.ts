import { liveFanService } from '#layers/BaseLive/server/services/live-fan.service'

/** Public: explore livestreamers (enabled fan pages with live status). */
export default defineEventHandler(async () => {
  return liveFanService.listPublicStreamers()
})
