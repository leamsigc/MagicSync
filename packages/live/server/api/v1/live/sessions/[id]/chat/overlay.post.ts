import { liveOverlayService } from '#layers/BaseLive/server/services/live-overlay.service'
import { liveSessionService } from '#layers/BaseLive/server/services/live-session.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

/**
 * Creates (or rotates) the token for the public OBS chat overlay and returns
 * the URL to paste into a browser source.
 */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Session id is required' })

  await liveSessionService.get(auth, id, event)

  const body = await readBody(event) as { ttlHours?: number } | undefined
  const { token, expiresAt } = await liveOverlayService.createToken(id, body?.ttlHours)
  const origin = getRequestURL(event).origin

  return {
    token,
    expiresAt,
    url: `${origin}/overlay/chat/${token}`
  }
})
