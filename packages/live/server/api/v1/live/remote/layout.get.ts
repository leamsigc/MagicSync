import { liveRemoteService } from '#layers/BaseLive/server/services/live-remote.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

/** Owner: saved monitor layout for this user/business. */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const query = getQuery(event) as { businessId?: string }
  return liveRemoteService.getLayout(auth, query.businessId, event)
})
