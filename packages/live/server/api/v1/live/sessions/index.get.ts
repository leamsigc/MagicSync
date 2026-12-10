import { liveSessionService } from '#layers/BaseLive/server/services/live-session.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const query = getQuery(event) as { businessId?: string }
  return liveSessionService.list(auth, query.businessId, event)
})
