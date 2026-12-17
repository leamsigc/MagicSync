import { liveSessionService } from '#layers/BaseLive/server/services/live-session.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

/**
 * Explicit Facebook live-video creation. Creates the live video on the Page
 * (so the backend knows the live video id for comments) and stores the
 * destination. Returns the ingest coordinates once for the publishing client.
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
    platform: 'facebook',
    socialAccountId: body.socialAccountId,
    title: body.title,
    description: body.description
  }, event)
})
