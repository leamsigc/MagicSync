import { liveFanService } from '#layers/BaseLive/server/services/live-fan.service'
import { liveRemoteHub } from '#layers/BaseLive/server/services/live-remote-hub.service'

/** Public SSE: capture events for a fan page (live status + new tips). */
export default defineEventHandler(async (event) => {
  const handle = getRouterParam(event, 'handle')
  if (!handle) throw createError({ statusCode: 400, statusMessage: 'Handle is required' })
  const page = await liveFanService.getByHandle(handle)
  setResponseHeaders(event, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  })
  const response = event.node.res
  response.flushHeaders?.()
  const write = (payload: unknown) => response.write(`data: ${JSON.stringify(payload)}\n\n`)
  write({ type: 'hello', handle: page.handle })
  const unsubscribe = liveRemoteHub.subscribeFan(handle, payload => write(payload))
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
