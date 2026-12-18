import { liveChatRelay } from '#layers/BaseLive/server/services/live-chat-relay.service'
import { liveSessionService } from '#layers/BaseLive/server/services/live-session.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'
import { normalizeLivePlatformFilter } from '#layers/BaseLive/server/utils/platform'

/**
 * Unified chat stream (SSE). Replays the recent history, then forwards new
 * normalized comments from connected platforms. `?platform=facebook` filters to
 * one platform; omit or pass `ALL` to aggregate every platform.
 */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Session id is required' })

  const session = await liveSessionService.get(auth, id, event)
  const platform = normalizeLivePlatformFilter(getQuery(event).platform)

  if (session.status === 'live') {
    await liveChatRelay.start(id)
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

  const recent = await liveChatRelay.history(id, { limit: 50, platform })
  if (response.destroyed) return
  for (const message of recent) write(message)

  const unsubscribe = liveChatRelay.subscribe(id, (message) => {
    if (!platform || message.platform === platform) write(message)
  })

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
