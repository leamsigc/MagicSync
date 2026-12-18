# Dashboards: home picker, toolbox gallery, video wizard

The three working surfaces a signed-in user with a business lands on:
`/app/home` (business picker), `/app/toolbox` (the tool registry gallery), and
`/app/post/video` (the four-step video wizard). The video drive stops at the
script editor — **never** advance to Review & Publish. Driven and proven
2026-12-17.

## Sub-features

- `dash-home-picker` — `/app/home` renders the business picker listing the saved business.
- `dash-home-add-tile` — the picker carries the same Add Business tile as onboarding (`[data-test="add-business-button"]`).
- `dash-toolbox-gallery` — `/app/toolbox` shows the tool registry grouped by category; at least five cards link to `/tools/…` or `/app/tools/…`.
- `dash-toolbox-carousel` — the public `carousel-creator` tool is linked from the gallery.
- `dash-video-step1` — the wizard's topic textarea gates its Generate button: disabled until a topic is typed.
- `dash-video-step2` — generating moves the wizard to the "Refine your script" editor (local placeholder generator, no backend call).

## How to get to it (user POV)

- **Home:** the app's default landing route, `/app/home`.
- **Toolbox:** the TOOLS group in the sidebar, or `/app/toolbox`.
- **Video post:** the compose entry in the sidebar, or `/app/post/video`.
- All three sit behind the business gate — a business-less account is redirected
  to `/app/business/initial` first (see `platform-business.md`).

## Driving it with Playwright

Preconditions:

- Doctor passes; dev server on `http://localhost:3000`.
- Throwaway user + business via `createTestUser` / `createActiveBusiness`
  (business named `Platform Dash E2E`).
- Spec: `packages/site/tests/e2e/verify-platform-dashboards.spec.ts` — 3 serial tests.

- **Home picker.** `page.goto('/app/home')`, `waitForHydration`. The body carries
  the business name and the Add Business tile is visible. Screenshot
  `01-home-business-picker.png`.
- **Toolbox.** `page.goto('/app/toolbox')`. Expect a heading matching
  `/toolbox|tools/i`. Count card links with
  `page.locator('a[href^="/tools/"], a[href^="/app/tools/"]')` filtered to exclude
  the nav — expect ≥ 5. Assert the `a[href="/tools/carousel-creator"]` link is
  visible. Screenshot `02-toolbox.png`.
- **Video wizard, gated generate.** `page.goto('/app/post/video')`. Expect the
  "Create Video Post" heading. The Generate Script button must start **disabled**
  — assert that gate before typing.
- **Fill the topic.** Type into
  `page.getByPlaceholder(/Describe your video topic/i)`; Generate becomes enabled.
  Screenshot `03-video-step1-filled.png`.
- **Generate and stop.** Click Generate; the local placeholder moves the wizard to
  "Refine your script" within 30s. Screenshot `04-video-step2-script.png`.
  **Stop here.** Never drive Review & Publish.

## Gotchas

- **The Generate gate is the assertion.** A video wizard whose button is enabled
  with an empty topic would let a stray click burn an LLM call. Assert
  `toBeDisabled()` first — it is a feature, not an obstacle.
- **The generator is a local placeholder.** No backend call happens on Generate,
  so the step-2 transition is a UI timer, not a network round-trip. Do not wait
  on responses; wait on the "Refine your script" heading.
- **Never cross into Review & Publish.** That surface can create real posts. The
  hard stop is after the script editor; the spec's last line says so in a comment.
- **Toolbox cards are links, not buttons.** Counting `button` elements finds
  nothing; the registry renders `a[href^="/tools/"]`. Filter out nav links or the
  sidebar inflates the count.
- **The Add Business tile is shared with onboarding.** Same `data-test` hook on
  `/app/home` and `/app/business/initial` — one selector covers both surfaces.