import { requireLiveAuth } from '../utils/live-auth'

/**
 * Auth gate for /api/v1/live. The global BaseAuth middleware skips this
 * prefix; this middleware accepts a Better Auth session or an API key and
 * stores the resolved context on the request.
 */
export default defineEventHandler(async (event) => {
  const path = (event.path ?? '').split('?')[0] ?? ''
  if (!path.startsWith('/api/v1/live')) return
  await requireLiveAuth(event)
})
