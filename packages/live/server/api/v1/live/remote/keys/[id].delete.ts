import { liveRemoteService } from '#layers/BaseLive/server/services/live-remote.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

/** Owner: revoke a streamer key. */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Key id is required' })
  return liveRemoteService.revokeKey(auth, id, event)
})
