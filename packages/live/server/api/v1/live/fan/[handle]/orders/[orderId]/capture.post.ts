import { liveOrdersService } from '#layers/BaseLive/server/services/live-orders.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

/** Capture an order: `created -> capturing -> captured` (30-min deadline). */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  if (auth.via !== 'session') throw createError({ statusCode: 403, statusMessage: 'Capture requires a signed-in viewer' })
  const orderId = getRouterParam(event, 'orderId')
  if (!orderId) throw createError({ statusCode: 400, statusMessage: 'Order id is required' })
  return liveOrdersService.capture(auth, orderId)
})
