import { liveFanService } from '#layers/BaseLive/server/services/live-fan.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

/** Owner: get-or-create the fan page for a business. */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const body = await readBody(event) as { businessId?: string } | undefined
  return liveFanService.ensureForBusiness(auth, body?.businessId, event)
})
