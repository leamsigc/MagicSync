# Live sessions (API-only)

The live layer has **no page**: there is no `/app/live` route, and finding no
page under `packages/*/app/pages` is not a missing-feature bug. The surface is
proven over real HTTP against `/api/v1/live/sessions/*`. Nothing here touches
Facebook live-video or destination endpoints — no external platform is
contacted. Driven and proven 2026-12-17.

## Sub-features

- `live-anon-refused` — an unauthenticated caller gets 401 from the sessions list.
- `live-business-gate` — an authenticated create without `businessId` gets 400.
- `live-lifecycle` — create → list → read → end walks the state machine:
  initial status `created`, the session appears in the business list, the title
  round-trips, and after END the status is `ended`.
- `live-idempotent-end` — a second END on an ended session is tolerated (no 5xx):
  the state machine declares END from `ended` too.

## How to get to it (user POV)

- There is no user-facing route. This is a programmatic surface consumed by
  future live-tooling; the only "entry" is the REST API.

## Driving it with Playwright

Preconditions:

- Doctor passes; dev server on `http://localhost:3000`.
- Throwaway user + business via `createTestUser` / `createActiveBusiness`
  (business named `Platform Live E2E`).
- Spec: `packages/site/tests/e2e/verify-platform-live.spec.ts` — 4 serial tests,
  all HTTP-only. No browser page is opened; no evidence screenshots exist by
  design — the pass/fail record in the run output **is** the evidence.

- **Anonymous refusal.** Open a throwaway `playwright.request.newContext()` and
  GET `/api/v1/live/sessions`. Expect exactly 401. Dispose the context.
- **Business gate.** POST `/api/v1/live/sessions` with `{ title }` and
  `headers: authHeaders(user)` but **no** `businessId`. Expect 400.
- **Full lifecycle.** POST create with `{ title, businessId }`. The response may
  put fields at the top level or under `data` — read both (`body.id ??
  body.data?.id`). Expect initial status `created`.
- **List.** GET `/api/v1/live/sessions?businessId=…`. The body may be a bare
  array or `{ sessions: [...] }` — handle both shapes. The created id must appear.
- **Read.** GET `/api/v1/live/sessions/{id}`; the title must round-trip.
- **End.** POST `/api/v1/live/sessions/{id}/end`; re-read and expect status
  `ended`.
- **Double END.** Create a second session, END it twice. The second call must be
  `< 500` — the state machine tolerates a repeated terminal transition.

## Gotchas

- **No page means no page bug.** Do not "fix" a missing `/app/live` route; the
  layer was designed API-only.
- **Two response shapes per endpoint family.** Create may answer `{ id, status }`
  or `{ data: { id, status } }`; list may answer `[...]` or `{ sessions }`. The
  spec reads both — keep that tolerance until a contract test pins one.
- **Anonymous = fresh context.** The 401 test must use a throwaway request
  context, never the shared `authed` one — a stale session cookie there would
  silently turn the refusal test into a 200.
- **The 400 on missing businessId is the ownership predicate showing.** Every
  live write folds business ownership in; a create without the gate is refused
  before any row is touched.
- **Never point this at Facebook.** The live endpoints here manage internal
  session records only. Anything named `live-video` or destination-bound is out
  of scope for this drive.