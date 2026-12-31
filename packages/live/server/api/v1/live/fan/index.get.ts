import { liveFanService } from '#layers/BaseLive/server/services/live-fan.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

/** Owner: fan pages for a business. */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const query = getQuery(event) as { businessId?: string }
  return liveFanService.listForBusiness(auth, query.businessId, event)
})
