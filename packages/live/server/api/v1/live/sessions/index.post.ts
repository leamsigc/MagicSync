import { liveSessionService } from '#layers/BaseLive/server/services/live-session.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const body = await readBody(event) as {
    title?: string
    description?: string
    businessId?: string
    metadata?: Record<string, unknown>
  } | undefined
  return liveSessionService.create(auth, {
    title: body?.title ?? 'Live production',
    description: body?.description,
    businessId: body?.businessId,
    metadata: body?.metadata
  }, event)
})
