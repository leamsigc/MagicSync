import { liveChatRelay } from '#layers/BaseLive/server/services/live-chat-relay.service'
import { liveOverlayService } from '#layers/BaseLive/server/services/live-overlay.service'

/**
 * Token-gated SSE stream for the public OBS chat overlay. The token replaces
 * the user session; it is validated on every connection.
 */
export default defineEventHandler(async (event) => {
  const token = getRouterParam(event, 'token')
  const resolved = token ? await liveOverlayService.resolve(token) : null
  if (!token || !resolved) {
    throw createError({ statusCode: 404, statusMessage: 'Overlay link is invalid or expired' })
  }

  const sessionId = resolved.session.id
  if (resolved.session.status === 'live') {
    await liveChatRelay.start(sessionId)
  }

  setResponseHeaders(event, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  })

  const response = event.node.res
  response.flushHeaders?.()

  const write = (payload: unknown) => {
    response.write(`data: ${JSON.stringify(payload)}\n\n`)
  }

  const recent = await liveChatRelay.history(sessionId, { limit: 20 })
  if (response.destroyed) return
  for (const message of recent) write(message)

  const unsubscribe = liveChatRelay.subscribe(sessionId, write)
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
