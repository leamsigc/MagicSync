import { liveRemoteHub } from '#layers/BaseLive/server/services/live-remote-hub.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'
import { businessAccessService } from '#layers/BaseDB/server/services/business-access.service'

/** Monitor SSE: preview frames + state pushed by one connected device. */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const businessId = getRouterParam(event, 'businessId')
  const deviceId = getRouterParam(event, 'deviceId')
  if (!businessId || !deviceId) throw createError({ statusCode: 400, statusMessage: 'businessId and deviceId are required' })
  const access = await businessAccessService.resolve(auth.userId, businessId, event)
  if (!access.success || !access.data) throw createError({ statusCode: 404, statusMessage: 'Business not found' })
  setResponseHeaders(event, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  })
  const response = event.node.res
  response.flushHeaders?.()
  const write = (payload: unknown) => response.write(`data: ${JSON.stringify(payload)}\n\n`)
  const unsubscribe = liveRemoteHub.subscribeMonitor(businessId, deviceId, payload => write(payload))
  const keepAlive = setInterval(() => response.write(': ping\n\n'), 15000)
  keepAlive.unref?.()
  await new Promise<void>((resolve) => {
    let closed = false
    const close = () => {
      if (closed) return
      closed = true
      clearInterval(keepAlive)
      unsubscribe()
      resolve()
    }
    event.node.req.on('close', close)
    response.on('close', close)
  })
})
