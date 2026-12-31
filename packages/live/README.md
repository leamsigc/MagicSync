# @local-monorepo/live — MagicSync Live cloud layer

Cloud side of the MagicSync Live integration: live sessions, platform
live-video creation, ingest destinations, the unified chat relay (SSE) and the
OBS chat overlay. Composed by the site (`@local-monorepo/live` in
`packages/site/nuxt.config.ts`).

## Auth

- `x-api-key` (Better Auth API keys, created in the web app under App → Keys) —
  used by the MagicSync Live app. Keys are scoped to a business.
- Better Auth session cookie — used by the web app. Session callers pass
  `businessId` in the body/query; ownership is checked via
  `businessAccessService`.

`/api/v1/live` is exempted from the global session gate and guarded by
`server/middleware/0002.live-auth.ts`. The overlay routes are outside `/api`
and are gated by an opaque, expiring token.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/v1/live/sessions` | Create a live session |
| GET | `/api/v1/live/sessions?businessId=` | List sessions |
| GET | `/api/v1/live/sessions/:id` | Session + destinations |
| POST | `/api/v1/live/sessions/:id/start` | Mark live, start the chat relay |
| POST | `/api/v1/live/sessions/:id/end` | End the session and the relay |
| GET | `/api/v1/live/accounts` | Connected accounts for the API key's business (`?platform=facebook`) — account picker |
| POST | `/api/v1/live/connect` | Browser connect step 1 (session-only): create a key for the picked business and return a one-time handoff id — never the key. Picker: `/app/connect-live?state=…`, then `magicsync://connect?handoff=…&state=…` |
| POST | `/api/v1/live/connect/redeem` | Browser connect step 2 (public): redeem a handoff once with the app-generated `state` for its key (5-minute TTL, single-use) |
| GET | `/api/v1/live/sessions/:id/destinations` | List destinations (no keys) |
| POST | `/api/v1/live/sessions/:id/destinations` | Attach a destination; Facebook creates the live video and returns the ingest once |
| DELETE | `/api/v1/live/sessions/:id/destinations/:destinationId` | Detach |
| POST | `/api/v1/live/sessions/:id/facebook/live-video` | Explicit Facebook live video creation |
| GET | `/api/v1/live/sessions/:id/chat` | SSE unified chat (`?platform=facebook`) |
| GET | `/api/v1/live/sessions/:id/chat/history` | REST history |
| GET | `/api/v1/live/sessions/:id/chat/status` | Session/destination/relay status |
| POST | `/api/v1/live/sessions/:id/chat/overlay` | Create an overlay token + URL |
| GET | `/overlay/chat/:token` | Public OBS browser-source HTML |
| GET | `/overlay/chat/:token/stream` | Token-gated SSE for the overlay |

## Fan pages, tips & travel (B1–B5)

Fan pages (`live_fan_pages`), tip/effect/media orders (`live_orders`,
`live_deliveries`), subscriber allowances (`live_subscriber_allowances`),
moderation (`live_moderation_queue`), remote-control keys/layouts
(`live_remote_keys`, `live_monitor_layouts`) and travel places
(`live_places`, `live_place_tags`) are added by migration
`0016_fan_tip_travel_remote.sql` (journal entry 16). Schema:
`packages/db/db/live/{fan,remote,places}.ts`.

Public pages: `/f/[handle]` (fan page, live status + SSE) and `/t/[handle]`
(travel map: places, tags, planned/visited filters). Owner pages:
`/app/business/[id]/live/{fan,places,remote}`.

Order lifecycle: `created -> capturing -> captured` (30-minute deadline).
Allowances decrement only on successful capture. Stripe capture/webhook is
gated on `STRIPE_SECRET_KEY`/`STRIPE_WEBHOOK_SECRET` (503 when unconfigured);
PayPal is deferred. Moderated media waits in the moderation queue before
delivery.

Remote control: the app dials out to `WS /api/v1/live/remote/app?key=…`
(challenge/salt HMAC handshake — see `server/utils/live-remote-protocol.ts`);
monitors use SSE `/api/v1/live/remote/:businessId/:deviceId/events` and
`POST …/control` (`ActionRegistry` ops, Producer/Viewer roles, timeouts).
State is single-instance in-memory (`live-remote-hub.service.ts`); a shared
pub/sub is needed for multiple Nitro instances. Streamer keys are stored
hashed + AES-256-GCM encrypted (`NUXT_PUBLISH_SECRET` or
`NUXT_LLM_JWT_SECRET` required) and the raw key is shown once.

Viewer OAuth: Twitch/Kick `genericOAuth` providers are gated on
`NUXT_TWITCH_CLIENT_ID`/`NUXT_TWITCH_CLIENT_SECRET` and
`NUXT_KICK_CLIENT_ID`/`NUXT_KICK_CLIENT_SECRET`; Google login is the fallback.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/v1/live/fan/:handle` | Public fan page + settings |
| GET | `/api/v1/live/fan/:handle/events` | SSE live status |
| POST | `/api/v1/live/fan/:handle/orders` | Create tip/effect/media/subscription order |
| POST | `/api/v1/live/fan/orders/:id/capture` | Capture (Stripe PaymentIntent) |
| POST | `/api/v1/live/webhooks/stripe` | Stripe webhook (idempotent finalize) |
| GET/POST/PUT | `/api/v1/live/fan` | Owner fan-page settings |
| GET | `/api/v1/live/fan/orders` | Owner order list |
| GET/PUT | `/api/v1/live/fan/moderation[/:id]` | Moderation queue |
| GET/POST | `/api/v1/live/places` | Owner CRUD (public list via `?handle=`) |
| POST | `/api/v1/live/places/import` | KML import |
| WS | `/api/v1/live/remote/app` | App dial-out, challenge/salt handshake |
| GET | `/api/v1/live/remote/devices` | Connected devices |
| GET/POST/DELETE | `/api/v1/live/remote/keys[/:id]` | Streamer keys |
| GET/PUT | `/api/v1/live/remote/layout` | Saved monitor layout |
| GET | `/api/v1/live/remote/:businessId/:deviceId/events` | SSE preview/state |
| POST | `/api/v1/live/remote/:businessId/:deviceId/control` | Issue ActionRegistry op |

## Environment

| Variable | Default | Purpose |
| --- | --- | --- |
| `MAGICSYNC_GRAPH_VERSION` | `v25.0` | Facebook Graph API version |
| `MAGICSYNC_LIVE_CHAT_POLL_MS` | `3000` | Facebook comment poll interval |
| `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` | — | Fan tip capture (optional; 503 when unset) |
| `NUXT_TWITCH_*` / `NUXT_KICK_*` | — | Viewer OAuth providers (optional) |

The Facebook Page token is read from the connected social account (encrypted at
rest) created by the connect layer. Creating a live video requires the Page
permissions `pages_show_list`, `pages_read_engagement` (comments) and
`pages_manage_posts` (live video creation).

## Limitations / next steps

- Chat is implemented for Facebook. YouTube/Instagram/TikTok need their live
  video + comment APIs (add a service beside `facebook-live.service.ts`).
- The relay timers live in the Nitro process; a multi-instance deployment needs
  a shared pub/sub (or a job queue) instead.
- The overlay HTML is intentionally minimal; it is a transparent browser-source
  page, not a configurable widget.
- Migration: `packages/db/db/migrations/0015_live_tables.sql` (journal entry 15) and `0016_fan_tip_travel_remote.sql` (journal entry 16, fan/tip/travel/remote).
- Stripe capture, the webhook and Twitch/Kick OAuth are env-gated and
  unverified without real keys.
- Tests: `pnpm --filter @local-monorepo/live test` (24 unit tests: remote
  handshake protocol, fan settings, KML parsing and connect-handoff
  generation/expiry/state matching).
