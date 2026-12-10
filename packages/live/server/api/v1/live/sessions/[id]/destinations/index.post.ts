import { liveSessionService, type AddDestinationInput } from '#layers/BaseLive/server/services/live-session.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Session id is required' })
  const body = await readBody(event) as AddDestinationInput | undefined
  if (!body?.platform) {
    throw createError({ statusCode: 400, statusMessage: 'platform is required' })
  }
  return liveSessionService.addDestination(auth, id, body, event)
})
