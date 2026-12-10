import { liveChatRelay } from '#layers/BaseLive/server/services/live-chat-relay.service'
import { liveSessionService } from '#layers/BaseLive/server/services/live-session.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Session id is required' })

  const session = await liveSessionService.get(auth, id, event)
  const relay = liveChatRelay.status(id)

  return {
    sessionStatus: session.status,
    destinations: session.destinations.map(destination => ({
      id: destination.id,
      platform: destination.platform,
      status: destination.status,
      liveVideoId: destination.liveVideoId
    })),
    relay
  }
})
