import { liveSessionService } from '#layers/BaseLive/server/services/live-session.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

/**
 * Explicit YouTube live broadcast/stream creation. Creates and binds a YouTube
 * liveBroadcast + liveStream, stores the destination, and returns the ingest
 * coordinates once for the publishing client.
 */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Session id is required' })
  const body = await readBody(event) as {
    socialAccountId?: string
    title?: string
    description?: string
  } | undefined
  if (!body?.socialAccountId) {
    throw createError({ statusCode: 400, statusMessage: 'socialAccountId is required' })
  }
  return liveSessionService.addDestination(auth, id, {
    platform: 'youtube',
    socialAccountId: body.socialAccountId,
    title: body.title,
    description: body.description
  }, event)
})
