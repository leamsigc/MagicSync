# Platform identity: register, login, profile, keys, notifications, invitations

The identity surfaces a brand-new account touches: the real `/register` and
`/login` forms, the merged `/app/profile` view, `/app/keys` (API key CRUD),
`/app/notifications` (covered in detail by `notifications.md`), and the
`/accept-invitation` flow. Everything here runs against the live dev server with
throwaway users only. Driven and proven 2026-12-17.

## Sub-features

- `auth-register-form` — `/register` renders the real form; submitting creates a real account.
- `auth-register-verified` — the new account can sign in over the API once email verification is bypassed in the local DB.
- `auth-login-gate` — the login form is OAuth-only by design; a direct email/password submit raises the Coming Soon toast and creates no session.
- `auth-login-api` — server-side `/api/auth/sign-in/email` still works even though the form gate blocks it.
- `auth-profile-merged` — `/app/profile` renders the merged profile + account view with the user's real name and email.
- `auth-keys-crud` — `/app/keys` creates a real API key through the dialog, lists it over the API, and deletes it through the API.
- `auth-notifications` — the preferences card, fourteen switches, and the persisted row (see `notifications.md`).
- `auth-accept-invitation` — a team invitation issued by the owner is accepted by a brand-new address through `/accept-invitation`.

## How to get to it (user POV)

- **Register:** the `/register` route, or the call-to-action on `/login`.
- **Login:** the sidebar or header sign-in entry, or `/login` directly.
- **Profile:** the account avatar menu, or `/app/profile`.
- **Keys:** SETUP group in the sidebar, or `/app/keys`.
- **Notifications:** the Settings group, or `/app/notifications`.
- **Accept invitation:** the link in the invitation email, or `/accept-invitation?token=…`.

## Driving it with Playwright

Preconditions:

- Doctor passes; dev server answers on `http://localhost:3000`.
- Throwaway users via `createTestUser` (spec fixture helper) — never reuse a real account.
- Spec: `packages/site/tests/e2e/verify-platform-auth.spec.ts` — 6 serial tests, `test.setTimeout(300_000)` each.
- Auth routes are rate limited to 10 requests/minute per IP and every fixture user costs two of them (signup + signin). The `postAuth` helper waits out `Retry-After`; keep serial mode and one worker.

- **Register through the form.** Run `page.goto('http://localhost:3000/register')`, fill the labelled fields, submit. The account exists; capture `01-register-form-filled.png` / `02-register-after-submit.png`.
- **Prove sign-in over the API.** Bypass verification in the local libSQL DB (`UPDATE user SET email_verified = 1`), then POST `/api/auth/sign-in/email`. Poll, do not fixed-wait: Turso replication lag makes the first read miss the row.
- **Assert the login gate.** Run `page.goto('/login')`, fill email/password, submit. Expect the Coming Soon toast and **no** session cookie on the page context. Then sign the same user in through a throwaway request context and expect 200 — the gate is UI-only, the API still works.
- **Profile second view.** `page.goto('/app/profile')`; the header carries the registered name and the account card the email. Screenshot `05-profile-header.png`.
- **Keys, UI first.** `page.goto('/app/keys')`; the business switcher selects the active business and unlocks **Create API Key**. Open the dialog, fill the name, submit. Screenshot the dialog and the post-create state.
- **Keys second view: the API.** Run `authed.get('/api/v1/api-keys?businessId=…', { headers: authHeaders(user) })`. The body is `{ apiKeys, total, role }` — no `data` wrapper. Find the row by name, then delete it with `DELETE /api/v1/api-keys` and body `{ businessId, keyId }` so the fixture leaves nothing.
- **Notifications.** Flip the first in-app switch, then re-read `/api/v1/notifications/preferences` and expect the flipped row `customized: true`. Full drive in `notifications.md`.
- **Accept invitation.** The owner POSTs `/api/v1/business/{id}/invite` with `{ emails: [...], role: 'member' }`. The invitee signs up, opens `/accept-invitation?token=…`, and the page accepts in the UI. Screenshot the accepted state.

## Gotchas

- **The login form is OAuth-only on purpose** (commit a406cdb0). A Coming Soon toast on email/password submit is the gate holding, not a bug. Prove the API path separately.
- **Raw `/api/auth` POSTs need Origin and Referer.** better-auth's CSRF check 403s with `MISSING_OR_NULL_ORIGIN` on cookie-bearing POSTs with no Origin. Send `headers: { origin: BASE, referer: BASE/login }`.
- **Playwright ignores a per-request `cookies` option.** `APIRequestContext` has no `cookies` field; it is silently dropped and the call falls back to the context jar. Pass the session as a `cookie` header instead — the `authHeaders(user)` helper in `tests/e2e/helpers/e2e-utils.ts` does this.
- **One request context, one user.** Signing a second user in through the same context overwrites `better-auth.session_token` (same cookie name), and every later API call in the spec silently authenticates as the wrong user. Secondary sign-ins (test 02's poll) must run in a throwaway context that is disposed afterwards.
- **The keys create endpoint answers 400, not 200, on a bad `expiresIn`.** better-auth requires `expiresIn >= 1` and rejects values below its minimum with "The expiresIn is smaller than the predefined minimum value." The dialog used to default to a raw `90` while its option values are seconds, so every untouched create 400ed. Fixed 2026-12-17 by defaulting the ref to `90 * 24 * 60 * 60`.
- **"Never" still expires.** The dialog's Never option is `0`, but better-auth rejects `expiresIn: 0` (`>=1`), and the page maps `0 || undefined` to the service default of 90 days. Known gap, reported not fixed: the API cannot express a non-expiring key through this field.
- **The key list body has no `data` wrapper.** It is `{ apiKeys, total, role }` at the top level. Reaching for `body.data` yields `undefined` and a confusing "not visible in list".
- **The business list is different.** `GET /api/v1/business` returns a `PaginatedResponse`: `{ success, data: [...], pagination }`. Two endpoints, two shapes; do not share a parser.
- **Rate limits share one window across the whole machine.** Every e2e run on this dev server spends the same 10/minute IP budget. The `postAuth` retry absorbs it; a bare 429 in a fixture is neighbour noise, not your feature failing.
- **Turso replication lag.** After a DB write, poll the read until it appears. A fixed `waitForTimeout` both flakes and wastes minutes.
- **The business name renders twice after acceptance.** The landing page carries
  it in the business switcher's label *and* a directory heading, so a bare
  `getByText(name)` trips Playwright's strict mode. Scope to
  `getByRole('heading', { name }).first()`.
- **`/accept-invitation` used to ship hardcoded copy.** Sixteen strings were hardcoded until 2026-12-17; the page now loads one four-locale JSON (`accept-invitation.json` with `en`/`es`/`de`/`fr` blocks). If you see raw keys there, the i18n wiring regressed.
