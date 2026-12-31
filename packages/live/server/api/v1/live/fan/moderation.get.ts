import { liveOrdersService } from '#layers/BaseLive/server/services/live-orders.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

/** Owner: moderation queue (captured media awaiting review). */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const query = getQuery(event) as { businessId?: string }
  return liveOrdersService.moderationList(auth, query.businessId, event)
})
