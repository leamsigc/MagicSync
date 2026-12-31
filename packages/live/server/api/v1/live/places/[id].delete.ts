import { livePlacesService } from '#layers/BaseLive/server/services/live-places.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

/** Owner: delete a place. */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Place id is required' })
  return livePlacesService.remove(auth, id, event)
})
