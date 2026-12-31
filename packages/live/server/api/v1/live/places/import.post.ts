import { livePlacesService } from '#layers/BaseLive/server/services/live-places.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

/** Owner: import places from a KML document. */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const body = await readBody(event) as { businessId?: string, kml?: string } | undefined
  if (!body?.kml) throw createError({ statusCode: 400, statusMessage: 'kml is required' })
  return livePlacesService.importKml(auth, body.businessId, body.kml, event)
})
