import { liveRemoteService } from '#layers/BaseLive/server/services/live-remote.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

/** Owner: list streamer keys (hashes never returned). */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const query = getQuery(event) as { businessId?: string }
  return liveRemoteService.listKeys(auth, query.businessId, event)
})
