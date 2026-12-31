import { liveFanService } from '#layers/BaseLive/server/services/live-fan.service'

/** Public: streamer's active social profile links (no tokens/secrets). */
export default defineEventHandler(async (event) => {
  const handle = getRouterParam(event, 'handle')
  if (!handle) throw createError({ statusCode: 400, statusMessage: 'Handle is required' })
  await liveFanService.getByHandle(handle)
  return liveFanService.publicSocials(handle)
})
