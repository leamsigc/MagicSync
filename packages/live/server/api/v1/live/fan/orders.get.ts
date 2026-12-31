import { liveOrdersService } from '#layers/BaseLive/server/services/live-orders.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

/** Owner: recent orders for the business fan page(s). */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const query = getQuery(event) as { businessId?: string }
  return liveOrdersService.listOrders(auth, query.businessId, event)
})
