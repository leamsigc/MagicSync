import { liveFanService } from '#layers/BaseLive/server/services/live-fan.service'

/** Public live status for a fan page. */
export default defineEventHandler(async (event) => {
  const handle = getRouterParam(event, 'handle')
  if (!handle) throw createError({ statusCode: 400, statusMessage: 'Handle is required' })
  return liveFanService.liveStatus(handle)
})
