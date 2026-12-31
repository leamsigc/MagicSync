import { livePlacesService } from '#layers/BaseLive/server/services/live-places.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

/** Owner: publish/unpublish a place on the public map. */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Place id is required' })
  const body = await readBody(event) as { isPublic?: boolean } | undefined
  return livePlacesService.publish(auth, id, body?.isPublic ?? true, event)
})
