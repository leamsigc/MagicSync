import { liveRemoteService } from '#layers/BaseLive/server/services/live-remote.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

/** Owner: mint a streamer key (raw value returned once). */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const body = await readBody(event) as { businessId?: string, deviceId?: string } | undefined
  return liveRemoteService.createKey(auth, body?.businessId, body?.deviceId ?? '', event)
})
