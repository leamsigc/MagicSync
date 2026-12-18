# Business identity: onboarding gate, wizard, directory, edit hub

The business layer a new account walks through: the `/app/business/initial`
onboarding gate, the create-business wizard, the `/app/business` directory, and
the `/app/business/[id]/edit` redirect into the workspace hub. No connected
social platform is touched. Driven and proven 2026-12-17.

## Sub-features

- `biz-onboarding-gate` — a brand-new account with no business is redirected to `/app/business/initial`.
- `biz-wizard-entry` — the gate's tile opens the wizard with `[data-test="add-business-button"]` and a step-one project screen.
- `biz-wizard-extraction` — step one offers AI extraction; **Skip AI Extraction** goes straight to the manual form. Never submit a URL here: it calls an LLM.
- `biz-wizard-save` — the manual form's **Save Business** persists the profile and lands on `/app/integrations` ("Connect your social media accounts").
- `biz-unlock` — with a business saved, `/app` is reachable and never redirects back to onboarding.
- `biz-directory` — `/app/business` lists the saved business.
- `biz-edit-redirect` — `/app/business/[id]/edit` replaces itself with `/app/business/[id]/content/edit`, the workspace hub, whose Business Details tab holds the saved name.

## How to get to it (user POV)

- **Gate:** any `/app` route on a business-less account redirects to `/app/business/initial`.
- **Wizard:** the gate's tile, or the Add Business tile on `/app/home`.
- **Directory:** the BUSINESS group in the sidebar, or `/app/business`.
- **Edit hub:** the directory row's edit action, or `/app/business/[id]/edit`.

## Driving it with Playwright

Preconditions:

- Doctor passes; dev server on `http://localhost:3000`.
- Throwaway user via `createTestUser`; spec
  `packages/site/tests/e2e/verify-platform-business.spec.ts` — 4 serial tests.
- Tests 01–03 share one user; test 02 saves the business the later tests read.

- **Gate first.** Fresh user, `page.goto('/app')`. Expect the URL to contain `/app/business/initial`. Screenshot `01-…`.
- **Open the wizard.** Click `[data-test="add-business-button"]`. Step one renders inside `[data-test="step-one"]` with a **Create New Project** heading. Screenshot `02-…`.
- **Skip extraction.** Click **Skip AI Extraction**. The manual form appears; **Save Business** becomes visible. Fill Business Name, Phone, Address, Website, Category, Description by label. Screenshot `03-…`.
- **Save and land.** Submit. `page.waitForURL('**/app/integrations')`, then expect "Connect your social media accounts". Screenshot `04-…`.
- **Unlock second view.** `page.goto('/app')` stays on `/app` (no onboarding redirect), and `/app/business` shows the business name. Screenshots `05-…`, `06-…`.
- **API second view.** Run `authed.get('/api/v1/business', { headers: authHeaders(user) })`. The body is a `PaginatedResponse`: `{ success, data: [...], pagination }` — the list is on `data`, an array. Screenshot nothing; assert the saved name is in `data`.
- **Edit redirect.** Resolve the saved business id from that list, `page.goto('/app/business/{id}/edit')`, wait for the URL to become `/app/business/{id}/content/edit`. Screenshot `07-edit-hub.png`.
- **Hub proof.** The hub is the business form, not an error page: body text carries no "Internal Server Error", and the Business Details tab's labelled input holds the saved name. Run `await expect(page.getByLabel('Business Name').first()).toHaveValue(BIZ)`.

## Gotchas

- **`StepZero.vue` is dead code.** It is never imported; the "Get Started" flow it describes does not exist. The real entry is the Add Business tile opening `AddBusinessModal` at `[data-test="step-one"]`. Do not write selectors against StepZero.
- **Never submit a URL in step one.** That path calls an LLM extraction. **Skip AI Extraction** is the deterministic route.
- **The wizard lands on `/app/integrations`, not `/app/home`.** The tile carries `initial-setup`, so after Save Business the redirect target is the integrations screen. Assert integrations copy, not the dashboard.
- **The hub input is not body text.** The saved name lives in an input value inside `BusinessDetailsTab` (a `UFormField` labelled `Business Name` around a `UInput`). `body.innerText()` will never contain it, and Playwright has **no `getByDisplayValue`** — use `getByLabel('Business Name')` with `toHaveValue`.
- **`[id]/edit` is a pure redirect.** `packages/site/app/pages/app/business/[id]/edit.vue` calls `navigateTo(.../content/edit, { replace: true })` and renders an empty div. Wait for the URL, then assert the hub.
- **Two list shapes live in this layer.** `GET /api/v1/business` is paginated (`data` array + `pagination`); other business routes return bare objects. Read the route before writing the parser.
- **The directory proof is UI, the edit proof is URL + input value.** The API list alone does not prove the directory renders; the hub body text alone does not prove the form loaded. Keep both views.
