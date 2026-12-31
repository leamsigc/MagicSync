import { liveFanService } from '#layers/BaseLive/server/services/live-fan.service'

/** Public live map: enabled fan pages with a stream location, plus live flag. */
export default defineEventHandler(async () => {
  return liveFanService.listOnMap()
})
