import { liveFanService } from '#layers/BaseLive/server/services/live-fan.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

/** Owner: update handle / settings / enabled for the business fan page. */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const body = await readBody(event) as {
    businessId?: string
    handle?: string
    settings?: unknown
    enabled?: boolean
  } | undefined
  return liveFanService.update(auth, body?.businessId, {
    handle: body?.handle,
    settings: body?.settings,
    enabled: body?.enabled
  }, event)
})
