import { liveOrdersService } from '#layers/BaseLive/server/services/live-orders.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

/** Owner: approve or reject a moderation item. Approval delivers. */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Moderation id is required' })
  const body = await readBody(event) as { decision?: string } | undefined
  if (body?.decision !== 'approved' && body?.decision !== 'rejected') {
    throw createError({ statusCode: 400, statusMessage: 'decision must be approved or rejected' })
  }
  return liveOrdersService.moderationReview(auth, id, body.decision, event)
})
