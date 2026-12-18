import { liveChatRelay } from '#layers/BaseLive/server/services/live-chat-relay.service'
import { liveSessionService } from '#layers/BaseLive/server/services/live-session.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'
import { normalizeLivePlatformFilter } from '#layers/BaseLive/server/utils/platform'

export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Session id is required' })

  await liveSessionService.get(auth, id, event)

  const query = getQuery(event) as { limit?: string; platform?: string }
  const limit = query.limit ? Number(query.limit) : 50
  return liveChatRelay.history(id, {
    limit: Number.isFinite(limit) ? limit : 50,
    platform: normalizeLivePlatformFilter(query.platform)
  })
})
