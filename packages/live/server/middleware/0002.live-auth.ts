import { requireLiveAuth } from '../utils/live-auth'

/**
 * Auth gate for /api/v1/live. The global BaseAuth middleware skips this
 * prefix; this middleware accepts a Better Auth session or an API key and
 * stores the resolved context on the request.
 *
 * Public (no gate) — handlers enforce their own session/business checks:
 *  - `/api/v1/live/fan/*`      public fan pages; writes require a session
 *  - `/api/v1/live/places/*`   public travel map reads
 *  - `/api/v1/live/webhooks/*` Stripe signature verification
 *  - `/api/v1/live/map`        public live-map pins (locations + live flag)
 *  - `/api/v1/live/streamers`  public livestreamer directory (enabled fan pages)
 *  - `/api/v1/live/streams`    public live + past broadcast archive (platform URLs)
 *  - `/api/v1/live/remote/app` WebSocket: challenge/salt keyed proof
 *  - `/api/v1/live/connect/redeem` one-time handoff redeem; the
 *    `handoffId` + app-generated `state` pair is the credential. The
 *    sibling `POST /api/v1/live/connect` stays gated (session-only).
 */
const PUBLIC_PREFIXES = ['/api/v1/live/fan/', '/api/v1/live/places/', '/api/v1/live/webhooks/']
const PUBLIC_PATHS = new Set([
  '/api/v1/live/remote/app',
  '/api/v1/live/connect/redeem',
  '/api/v1/live/map',
  '/api/v1/live/streamers',
  '/api/v1/live/streams'
])

export default defineEventHandler(async (event) => {
  const path = (event.path ?? '').split('?')[0] ?? ''
  if (!path.startsWith('/api/v1/live')) return
  if (PUBLIC_PATHS.has(path) || PUBLIC_PREFIXES.some(prefix => path.startsWith(prefix))) return
  await requireLiveAuth(event)
})
