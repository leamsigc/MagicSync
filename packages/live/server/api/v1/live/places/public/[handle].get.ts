import { livePlacesService } from '#layers/BaseLive/server/services/live-places.service'

/** Public: published places for a handle, with tag/planned/verified filters. */
export default defineEventHandler(async (event) => {
  const handle = getRouterParam(event, 'handle')
  if (!handle) throw createError({ statusCode: 400, statusMessage: 'Handle is required' })
  const query = getQuery(event)
  return livePlacesService.publicList(handle, {
    tag: typeof query.tag === 'string' ? query.tag : undefined,
    planned: query.planned === 'true' ? true : query.planned === 'false' ? false : undefined,
    verified: query.verified === 'true' ? true : query.verified === 'false' ? false : undefined
  })
})
