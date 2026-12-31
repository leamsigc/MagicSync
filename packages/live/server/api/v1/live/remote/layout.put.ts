import { liveRemoteService } from '#layers/BaseLive/server/services/live-remote.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

/** Owner: save the monitor layout for this user/business. */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const body = await readBody(event) as { businessId?: string, layout?: unknown } | undefined
  return liveRemoteService.saveLayout(auth, body?.businessId, body?.layout, event)
})
