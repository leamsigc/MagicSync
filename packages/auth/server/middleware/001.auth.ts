import { checkUserIsLogin } from '#layers/BaseAuth/server/utils/AuthHelpers'

/**
 * The single authentication gate for the API surface.
 *
 * Deny-by-default: everything under `/api` requires a session unless it is
 * explicitly listed here. The previous version only covered `/api/v1`, so the
 * `/api/ai-tools/**` and `/api/a2ui/**` namespaces were protected only by the
 * `authenticate()` call inside each handler — one forgotten line away from an
 * unauthenticated endpoint.
 */

/** Public by product design (shareable pages, podcast proxy, auth endpoints). */
const PUBLIC_API_PATHS = [
  '/api/auth',
  // nuxt-auth-utils' own session probe (`GET`/`DELETE /api/_auth/session`).
  // It returns `{}`/204 for anonymous callers; gating it turned every logged-out
  // page load into a 401 logged at error level with a stack.
  '/api/_auth',
  '/api/v1/assets/public',
  '/api/v1/podcast/search',
  '/api/v1/podcast/feed',
  '/api/v1/podcast/audio',
  '/api/v1/menu-board/public',
  '/api/v1/carousel/public',
  // Design-studio template library: public reads are anonymous (free tools
  // surface). Mutations and owned reads still call requireDesignAuth inside
  // the handlers, so widening the prefix does not expose writes.
  // Asset serving performs its own auth: a session owner/business check, or
  // a valid HMAC signature for automation links (batch/MP4/webhooks).
  '/api/v1/assets/serve',
  '/api/v1/image-editor/designs',
  '/api/v1/image-editor/google-fonts',
  '/api/v1/image-editor/backgrounds',
  // OAuth failure landing (see packages/connect/server/api/v1/social-accounts/
  // oauth-error.get.ts). Better Auth redirects here with `?error=<code>`; it
  // reads only that code and redirects onward, so anonymous sign-in failures
  // must reach it too.
  '/api/v1/social-accounts/oauth-error',
]

/** Use their own `x-api-key` verification middleware. */
const API_KEY_PREFIXES = ['/api/v1/cli', '/api/v1/live']

function matchesPrefix(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`) || (prefix.endsWith('/') && path.startsWith(prefix))
}

function isPublicApiPath(path: string): boolean {
  // Nitro-internal handlers only. A blanket `/api/_` would silently expose any
  // future internal route (Nitro's task trigger, devtools bridges, …).
  if (path.startsWith('/api/_nuxt_') || path.startsWith('/api/_content')) return true
  return PUBLIC_API_PATHS.some(prefix => matchesPrefix(path, prefix))
}

export default defineEventHandler(async (event) => {
  // h3 exposes `event.path` including the query string; matching must use the pathname.
  const path = (event.path ?? '').split('?')[0] ?? ''
  if (!path.startsWith('/api/')) return
  if (isPublicApiPath(path)) return
  if (API_KEY_PREFIXES.some(prefix => matchesPrefix(path, prefix))) return

  const log = useLogger(event)
  const user = await checkUserIsLogin(event)
  // SAFE: only log user.id — never email, role, image URL, or the full user object.
  log.info({ content: 'User authenticated', userId: user.id })

  if (user.role !== 'admin' && matchesPrefix(path, '/api/v1/admin')) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Forbidden',
      message: 'Admin access required.'
    })
  }
})
