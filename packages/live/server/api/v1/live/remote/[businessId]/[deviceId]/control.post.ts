import { liveRemoteHub } from '#layers/BaseLive/server/services/live-remote-hub.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'
import { businessAccessService } from '#layers/BaseDB/server/services/business-access.service'
import { canRemoteRole, canonicalizeRemoteOp, type RemoteRole } from '#layers/BaseLive/server/utils/live-remote-protocol'

/**
 * Issue an ActionRegistry op to a connected device and await its
 * response (10s timeout). Viewer role is read-only; the app re-checks
 * roles before executing.
 */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const businessId = getRouterParam(event, 'businessId')
  const deviceId = getRouterParam(event, 'deviceId')
  if (!businessId || !deviceId) throw createError({ statusCode: 400, statusMessage: 'businessId and deviceId are required' })
  const access = await businessAccessService.resolve(auth.userId, businessId, event)
  if (!access.success || !access.data) throw createError({ statusCode: 404, statusMessage: 'Business not found' })
  const body = await readBody(event) as { op?: string, data?: Record<string, unknown>, role?: string, timeoutMs?: number } | undefined
  if (!body?.op) throw createError({ statusCode: 400, statusMessage: 'op is required' })
  const role: RemoteRole = body.role === 'viewer' ? 'viewer' : 'producer'
  if (!canRemoteRole(role, body.op)) {
    throw createError({ statusCode: 403, statusMessage: `Viewer role may not issue ${body.op}` })
  }
  return liveRemoteHub.requestControl(
    businessId,
    deviceId,
    canonicalizeRemoteOp(body.op),
    body.data ?? {},
    Number.isFinite(body.timeoutMs) && body.timeoutMs! > 0 ? body.timeoutMs! : 10_000
  )
})
