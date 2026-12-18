# Publishing surfaces (inspection only)

Three routes make up the publishing surface: the legacy
`/app/business/[id]/publishing` redirect, the workspace hub's publishing tab at
`/app/business/[id]/content/publishing`, and the publish wizard at
`/app/business/[id]/publish`. This drive is **inspect-only**: everything is
proven to render, then it stops. No connection is created, no job is submitted,
and nothing is ever published to a connected platform. Driven and proven
2026-12-17.

## Sub-features

- `pub-legacy-redirect` — `/app/business/[id]/publishing` replaces itself with
  `/app/business/[id]/content/publishing`.
- `pub-hub-renders` — the hub renders real content (body length > 50 chars, no
  error-page copy).
- `pub-hub-empty-state` — a fresh business has no publishing connections; the
  empty state is the proof the read path works.
- `pub-jobs-api` — `GET /api/v1/publishing/jobs?businessId=…` answers 200 for the
  business (second view).
- `pub-wizard-renders` — `/app/business/[id]/publish` renders the destination
  wizard without any interaction.

## How to get to it (user POV)

- **Hub publishing tab:** the workspace hub's Publishing tab, or the legacy
  `/publishing` URL which redirects there.
- **Publish wizard:** the business's publish entry, or `/app/business/[id]/publish`.
- All sit behind the business gate and the hub layout.

## Driving it with Playwright

Preconditions:

- Doctor passes; dev server on `http://localhost:3000`.
- Throwaway user + business via `createTestUser` / `createActiveBusiness`
  (business named `Platform Publishing E2E`); keep `business.id` for URL building.
- Spec: `packages/site/tests/e2e/verify-platform-publishing.spec.ts` — 3 serial tests.

- **Legacy redirect.** `page.goto('/app/business/{id}/publishing')`, then
  `page.waitForURL(new RegExp('/app/business/{id}/content/publishing'))`.
  Screenshot `01-publishing-hub.png`.
- **Hub proof.** Body text is longer than 50 chars and matches neither
  `Internal Server Error` nor `Application error`.
- **Empty state.** The same URL on a fresh business shows the connections empty
  state — screenshot `02-publishing-empty.png`, same error-page exclusion.
- **Jobs second view.**
  `authed.get('/api/v1/publishing/jobs?businessId={id}', { headers: authHeaders(user) })`
  must be ok. Do not parse deeper — 200 is the contract this drive proves.
- **Wizard.** `page.goto('/app/business/{id}/publish')`; screenshot
  `03-publish-wizard.png`; same body-text assertions. **Stop.**

## Gotchas

- **Hard constraint: never act.** No Connect clicks, no job submits, no
  publishes. The moment a drive needs a mutation here, it belongs to a different
  task with explicit user approval — this surface reaches real platforms.
- **The legacy route is a redirect, not a page.** Wait for the URL to become
  `.../content/publishing` before asserting anything; screenshotting too early
  captures the pre-redirect shell.
- **The empty state is a pass.** A fresh business proving "no connections, no
  jobs" renders correctly is the read path working — do not treat the empty list
  as a missing feature.
- **Hub tabs render slow.** The hub loads workspace data before the publishing
  tab paints; a fixed ~3s settle (or hydration wait) before the body-text read,
  or the >50-char assertion races the render.
- **Jobs API shape is not pinned here.** The drive asserts only `res.ok()`. If a
  later task needs the body shape, read the route first — do not extend this
  inspection spec into a contract test by accident.