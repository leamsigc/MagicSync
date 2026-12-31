import { stripLocalePrefix } from '#layers/BaseShared/utils/locale'

const getRouteArea = (path: string): 'app' | 'auth' | null => {
  // Locale-blind: `/es/login` is the login page too, and `/de/app/...` is
  // still the app. Matching the raw path let prefixed routes slip through —
  // logged-in users saw `/es/login` instead of being sent back to the app.
  const clean = stripLocalePrefix(path)
  if (clean.startsWith('/app')) return 'app'
  if (clean.startsWith('/login') || clean.startsWith('/register')) return 'auth'
  return null
}

const isSafeRedirectPath = (redirect: unknown): redirect is string =>
  typeof redirect === 'string' && redirect.startsWith('/') && !redirect.startsWith('//')

const resumeRedirect = (redirect: unknown): string =>
  isSafeRedirectPath(redirect) ? redirect : '/app'

/**
 * A hydrated session is trusted between navigations; re-validating on every
 * click made each route change wait 170–370 ms on `/api/auth/get-session`.
 * Five minutes keeps expiry/ban detection timely without the per-nav cost.
 */
const SESSION_REVALIDATE_MS = 5 * 60 * 1000

export default defineNuxtRouteMiddleware(async (to) => {

  const area = getRouteArea(to.path)
  if (!area) return

  // Redirect targets keep the active locale: sending a German session to a
  // bare `/app` or `/login` would resolve to the default locale (English).
  const localePath = useLocalePath()
  const { loggedIn, fetchSession, sessionLoaded, sessionCheckedAt } = UseUser()

  const neverLoaded = !sessionLoaded.value
  const stale = Date.now() - sessionCheckedAt.value > SESSION_REVALIDATE_MS
  if (neverLoaded || stale) await fetchSession()

  if (!loggedIn.value) {
    if (area === 'app') {
      // Preserve the full target (path + query, e.g.
      // `/app/connect-live?state=<hex>`) so a visitor who logs in returns to
      // the page that sent them here — the browser-connect picker depends on
      // the `state` query surviving the login round-trip.
      const loginPath = localePath('/login')
      return navigateTo(`${loginPath}?redirect=${encodeURIComponent(to.fullPath)}`)
    }
    return
  }
  if (area === 'auth') return navigateTo(localePath(stripLocalePrefix(resumeRedirect(to.query.redirect))))
})
