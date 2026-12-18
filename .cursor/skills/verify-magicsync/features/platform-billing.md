# Billing (safe state)

`/app/billing` is the subscription surface. This deployment has **no Stripe
keys**, so what must be proved is the safe state: a "not configured" banner, all
three tabs switching without leaving the route, and every plan CTA a disabled
"Unavailable" button — no checkout or portal hand-off can fire. The overview API
is the second view. Driven and proven 2026-12-17.

## Sub-features

- `bill-overview-api` — `GET /api/v1/billing/overview` answers with `configured: false`.
- `bill-unconfigured-state` — the page shows the not-configured banner and states there is no active plan.
- `bill-tabs` — Plan, Payment and Invoices tabs all switch while staying on `/app/billing`.
- `bill-ctas-disabled` — every plan card carries a disabled "Unavailable" button; no Stripe hand-off.

## How to get to it (user POV)

- Choose **Billing** in the sidebar's account/settings group.
- Open `/app/billing` directly.
- The route sits behind the business gate: a fresh account with no business is
  redirected to `/app/business/initial` first.

## Driving it with Playwright

Preconditions:

- Doctor passes; dev server on `http://localhost:3000`.
- Throwaway user + business via `createTestUser` / `createActiveBusiness`
  (business named `Platform Billing E2E`).
- Spec: `packages/site/tests/e2e/verify-platform-billing.spec.ts` — 3 serial tests.
- Hard rule: **never** complete a Stripe flow. This deployment has no gateway; a
  checkout attempt can only fail or, worse, hit a real one if keys ever appear.

- **API second view first.** Run
  `authed.get('/api/v1/billing/overview', { headers: authHeaders(user) })`.
  The body carries `configured: false` at the top level (not on `data`).
- **Open the page.** Run `page.goto('http://localhost:3000/app/billing')` then
  `waitForHydration(page)`. Expect the not-configured banner copy and no active
  plan. Screenshot the unconfigured state.
- **Switch tabs.** Click Plan, Payment, Invoices in turn. After each click the
  URL must still be `/app/billing` — no navigation, no hand-off. Screenshot each
  tab panel.
- **Check the CTAs.** On the Plan tab, the first `button` named "Unavailable"
  reports `toBeDisabled()` and at least three such buttons are rendered — one per
  plan card. An enabled CTA means a gateway is configured and this drive must
  stop before clicking anything.
- **Proof.** Write to `.cursor/skills/verify-magicsync/evidence/platform-billing/`:
  the unconfigured page and each tab panel.

## Gotchas

- **`configured` is top level.** The overview body is not wrapped in `data`;
  reaching for `body.data.configured` reads `undefined` and looks like a missing
  flag.
- **The business gate runs first.** A user without a business never reaches
  `/app/billing`; create the fixture business before driving, or the page you
  screenshot is the onboarding redirect.
- **Tabs are not routes.** Switching Payment or Invoices must not change the URL.
  A URL change means the tab is a link and the safe-state assertion is void.
- **Disabled CTAs are the safety proof.** If any plan button is enabled, stop
  the drive: clicking it starts a checkout hand-off that this deployment must
  never exercise.
- **No Stripe keys means no customer portal either.** Do not probe portal URLs;
  the safe state is the whole story here.
