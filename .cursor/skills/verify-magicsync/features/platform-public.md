# Public surfaces: marketing home, blog, ui-preview

The unauthenticated surfaces: the marketing home at `/`, the Nuxt Content blog
(list at `/blog`, posts under `/blogs/<slug>`), and the `/ui-preview` component
gallery. No auth, no writes — every assertion is a render proof. Driven and
proven 2026-12-17.

## Sub-features

- `pub-home-renders` — `/` answers under 400 and shows its `h1` after hydration.
- `pub-blog-list` — `/blog` renders the post list with an `h1`.
- `pub-blog-post` — the first `/blogs/<slug>` link opens a real post whose `h1` renders.
- `pub-ui-preview` — `/ui-preview` renders the component gallery (body mentions
  component/preview copy).

## How to get to it (user POV)

- **Home:** the site root — first thing an anonymous visitor sees.
- **Blog:** the footer/header blog link, or `/blog` directly.
- **UI preview:** the internal component gallery at `/ui-preview` (dev aid).

## Driving it with Playwright

Preconditions:

- Doctor passes; dev server on `http://localhost:3000`.
- Spec: `packages/site/tests/e2e/verify-platform-public.spec.ts` — 3 tests, no
  fixtures, no auth contexts at all.

- **Home.** `page.goto('/')`; the navigation response status must be `< 400`
  (capture the `goto` return value — a 500 here fails before any locator runs).
  Then `waitForHydration(page)` and expect the first `h1` visible. Screenshot
  `01-marketing-home.png`.
- **Blog list.** `page.goto('/blog')`, hydrate, settle ~1.5s, expect the `h1`.
  Screenshot `02-blog-list.png`.
- **Blog post.** Take `page.locator('a[href^="/blogs/"]').first()`, read its
  `href`, click it, and `waitForURL(/\/blogs\/.+/)`. Hydrate, settle, expect the
  post's `h1`. Screenshot `03-blog-post.png`.
- **UI preview.** `page.goto('/ui-preview')`; the body must contain
  `/component|preview/i`. Screenshot `04-ui-preview.png`.

## Gotchas

- **List at `/blog`, posts at `/blogs/`.** The two prefixes differ by one `s`
  and a stray selector on either will silently match nothing. The post-link
  locator is `a[href^="/blogs/"]`.
- **Check the navigation status, not just the page.** `page.goto` returns a
  `Response | null`; asserting `res.status() < 400` catches SSR 500s that would
  otherwise surface as a confusing "h1 not found" timeout.
- **No fixtures, no auth.** These routes must work anonymously. If a drive here
  starts needing `loginWith`, the route moved behind the gate — that is a
  finding, not a fixture gap.
- **Hydration before text.** Nuxt Content pages stream; assert after
  `waitForHydration` plus a short settle, or the `h1` assertion races SSR swap.
- **This is the smoke tier.** These three routes prove the public shell renders;
  they prove nothing about content correctness. Deeper blog checks belong to the
  content task, not here.