import { liveSessionService } from '#layers/BaseLive/server/services/live-session.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const id = getRouterParam(event, 'id')
  const destinationId = getRouterParam(event, 'destinationId')
  if (!id || !destinationId) {
    throw createError({ statusCode: 400, statusMessage: 'Session and destination ids are required' })
  }
  return liveSessionService.removeDestination(auth, id, destinationId, event)
})
