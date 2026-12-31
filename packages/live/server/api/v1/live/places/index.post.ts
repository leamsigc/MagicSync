import { livePlacesService } from '#layers/BaseLive/server/services/live-places.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

/** Owner: create a place. */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const body = await readBody(event) as Record<string, unknown> & { businessId?: string }
  const { businessId, ...input } = body ?? {}
  return livePlacesService.create(auth, businessId, input, event)
})
