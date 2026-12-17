# Social connections (`/app/integrations`)

The provider directory plus the page/account pickers. This is where every
platform connection starts, and where an OAuth failure now lands with a readable
reason instead of a silent bounce back to the home page.

## Sub-features

- `connections-directory` lists the signed-in user's providers and pages, with
  the worst token health per provider.
- `connect-oauth-start` calls `linkSocial({ provider, callbackURL })` and leaves
  for the provider's consent screen (better-auth and manual-OAuth cards alike).
- `connect-oauth-error` returns from the provider with `?error=<code>`; the page
  logs nothing client-side, shows the translated toast from
  `directory.oauth_errors.*`, then removes the query parameter.

## How to get to it (user POV)

- Sidebar → **Integrations**, or `/app/integrations` directly.
- **Add connection** opens the provider picker; choosing a provider starts OAuth.
- A provider that rejects the link (wrong email, already linked elsewhere,
  revoked consent) sends the user back to the same page with the toast.

## Driving it with Playwright

Preconditions:

- Doctor passes on `http://localhost:3000`.
- A throwaway user from `createTestUser()` logged in with `loginWith()`.
- A connection is **not** required: the error state is a URL parameter, so it can
  be driven without touching a real provider.

Notes:

- The toast text is i18n copy; assert on a stable fragment (for example
  `/different email/i`), not the whole sentence.
- `reportOauthError()` runs after the page's initial data load, so wait for the
  toast rather than asserting immediately after navigation.
- Do not drive a real provider consent screen in a screenshot run — it needs
  live credentials and a human.
