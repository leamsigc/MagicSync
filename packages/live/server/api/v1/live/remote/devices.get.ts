import { liveRemoteHub } from '#layers/BaseLive/server/services/live-remote-hub.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'
import { resolveBusinessId } from '#layers/BaseLive/server/utils/live-auth'

/** Owner: devices currently connected via the remote WebSocket. */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const query = getQuery(event) as { businessId?: string }
  const businessId = resolveBusinessId(auth, query.businessId)
  return liveRemoteHub.listConnected(businessId).map(d => ({
    businessId: d.businessId,
    deviceId: d.deviceId,
    lastSeenAt: d.lastSeenAt
  }))
})
