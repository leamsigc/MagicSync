import { liveFanService } from '#layers/BaseLive/server/services/live-fan.service'
import { liveOrdersService } from '#layers/BaseLive/server/services/live-orders.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

/**
 * Viewer: effect-send credit balance for a fan page. `/api/v1/live/fan/`
 * is public in middleware, so this handler enforces a viewer session.
 */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  if (auth.via !== 'session') throw createError({ statusCode: 403, statusMessage: 'Credits require a signed-in viewer' })
  const handle = getRouterParam(event, 'handle')
  if (!handle) throw createError({ statusCode: 400, statusMessage: 'Handle is required' })
  await liveFanService.getByHandle(handle)
  return liveOrdersService.getCredits(auth, handle)
})
