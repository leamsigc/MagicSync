import { liveOrdersService } from '#layers/BaseLive/server/services/live-orders.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

/** Grant a viewer the current-month allowances of a subscriber tier. */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  if (auth.via !== 'session') throw createError({ statusCode: 403, statusMessage: 'Subscriptions require a signed-in viewer' })
  const handle = getRouterParam(event, 'handle')
  if (!handle) throw createError({ statusCode: 400, statusMessage: 'Handle is required' })
  const body = await readBody(event) as { tierId?: string } | undefined
  if (!body?.tierId) throw createError({ statusCode: 400, statusMessage: 'tierId is required' })
  return liveOrdersService.subscribe(auth, handle, body.tierId)
})
