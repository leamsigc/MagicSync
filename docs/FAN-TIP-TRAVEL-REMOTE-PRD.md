# Fan / tip / travel / remote-control PRD

Date: 2026-12-30
Status: **PRD only — no code changed.** Companion to
[`LIVE-INTEGRATION-PRD.md`](LIVE-INTEGRATION-PRD.md) and to
[`../MagicSync-live/docs/research/MOBLIN-DEEP-RESEARCH.md`](../MagicSync-live/docs/research/MOBLIN-DEEP-RESEARCH.md)
in the MagicSync Live repo (research: `eerimoq/moblin` +
`eerimoq/moblin_cloud`).

## Problem

MagicSync Live already streams and already has a cloud live layer
(`/api/v1/live` sessions, destinations, chat SSE, overlay tokens,
`live_*` tables, Better Auth, org-scoped API keys, Stripe billing).
What is missing is the fan-facing layer: a public page where viewers can
tip/subscribe and trigger overlays, a travel/places page, and a Web
remote-control surface for the app. Moblin Cloud implements all three
end-to-end (SolidJS frontend + Rust/Axum/SQLite backend); this PRD maps
that behaviour onto the Nuxt monorepo.

## Goals

1. Public fan/tip page per business: live status, tips, effects, media,
   subscriber tiers with monthly allowances.
2. Delivery of captured tips/effects/media to the running app over an
   outbound WebSocket, so the app triggers overlays on air.
3. Public travel/places page with map, clips, planned trips, tags,
   filters; owner CRUD + KML import.
4. Web remote control: preview + state + action controls from a browser,
   Producer vs Viewer roles, saved monitor layouts.
5. Viewer auth via Twitch/Kick (new `genericOAuth` providers) with
   Google login as fallback.

## Non-goals

- VTuber/bingo/pomodoro/chat bots; Moblin's account/premium system.
- PayPal (deferred; Stripe first, same pattern as billing).
- Conflating viewer subscriptions (fan-page allowances) with the SaaS
  billing plans (`free`/`team`/`business`).

## Pages

| Surface | Route | Audience |
|---|---|---|
| Fan/tip page | `/f/[handle]` | Viewers (public) |
| Fan settings | `/app/business/[id]/live/fan` | Owner |
| Travel/places | `/t/[handle]` | Viewers (public) |
| Places admin | `/app/business/[id]/live/places` | Owner |
| Remote control | `/app/business/[id]/live/remote` | Owner / Producer / Viewer |
| Streamer keys | `/app/business/[id]/live/keys` | Owner |

Handles are unique per business. Public pages: unauthenticated reads +
viewer-authenticated writes. Dashboard pages: session +
`businessAccessService`.

## API (under `/api/v1/live`, plus `WS /api/v1/live/remote/app`)

- Fan: `GET /fan/:handle`, `GET /fan/:handle/events` (SSE),
  `POST /fan/:handle/tips|effects|media`, `POST /fan/:handle/capture`,
  owner `GET|PUT /business/:id/fan/settings`.
- Subscriptions: `GET|POST /fan/:handle/subscriptions`,
  `GET /fan/:handle/allowances`.
- Places: `GET /places/:handle` (public); owner CRUD
  `POST|PUT|DELETE /business/:id/places[/:placeId]`,
  `POST /business/:id/places/import` (KML),
  `POST /business/:id/places/:id/publish`.
- Remote: `WS /remote/app` (app dials out, challenge/salt handshake),
  `GET /remote/:businessId/:device/events` (SSE snapshots/frames/events),
  `POST /remote/:businessId/:device/control` (issue an
  `ActionRegistry` op, await response with timeout),
  `GET|PUT /remote/:businessId/monitor-layout`.
- Payments: Stripe PaymentIntent capture + webhook
  `POST /api/v1/live/webhooks/stripe`.

## Schema (new migration after `0015_live_tables.sql`, `live_*` naming)

- `live_fan_pages`: `id`, `business_id`, `handle` (unique), `settings`
  (JSON: currency, tip amounts, effects, media price/seconds/moderated,
  subscriber tier allowances, message, accent, font), `enabled`.
- `live_orders`: `id`, `fan_page_id`, `viewer_id`, `kind`
  (`tip|effect|media|spin`), `amount_cents`, `currency`, `payee`
  (`stripe|twitch|kick`), `state`
  (`created|capturing|captured|failed|refunded`), `payload` (JSON).
- `live_deliveries`: `id`, `order_id`, `device_id`, `state`
  (`pending|sent|delivered|failed`), `attempts`.
- `live_places`: `id`, `business_id`, `lat`, `lng`, `name`, `date`,
  `text`, `links` (JSON), `picture`, `end_date`, `verified`, `spots`
  (JSON), `public`, `starts_at`, `ends_at`.
- `live_place_tags`: `place_id`, `tag`.
- `live_subscriber_allowances`: `fan_page_id`, `viewer_id`, `kind`,
  `month` (`YYYY-MM`), `used`, `limit`; PK
  `(fan_page_id, viewer_id, kind, month)`.
- `live_remote_keys`: `id`, `business_id`, `device_id`, `key_hash`,
  `created_at`, `expires_at`, `revoked_at`.
- `live_monitor_layouts`: `business_id`, `user_id`, `layout` (JSON).

Order lifecycle: `created → capturing → captured`, 30-minute deadline.
On capture, insert a delivery and push a `tip` event over the
remote-control WebSocket to all connected devices for the business.
Delivery retries with backoff; media is held for moderation when
enabled; one media delivery at a time per device. Allowances decrement
only on successful capture.

## App contract

The app dials out to `wss://<cloud>/api/v1/live/remote/app` with a
dedicated, rotatable streamer key (separate from the `x-api-key` used
for REST). The server issues a challenge + salt; the app answers with a
keyed proof. Traffic: `request{id,op,data}` / `response` / `event` /
`preview` (throttled JPEG, ≤ 2 fps, ≤ 640 px wide, only while a monitor
client is connected) / `ping`/`pong`. `op` is an `ActionRegistry` name
with the same aliases and role checks as the LAN
`StudioControlServer`. A captured tip arrives as an `event` and the app
triggers the matching scene action (HTML widget by id, overlay, or chat
message) — the app stays the single source of truth for what goes on
air.

## Phased PRs

1. **PR 1 — Fan foundation.** Migration + `live_fan_pages` + settings
   API + public `/f/[handle]` (live status, SSE) + dashboard settings.
   No payments.
2. **PR 2 — Tips + delivery.** Orders/capture/webhook,
   `live_deliveries`, remote-control WebSocket relay, app client
   receiving tip events and triggering overlays.
3. **PR 3 — Effects, media, moderation, allowances.** Twitch/Kick
   viewer OAuth, subscriber allowances.
4. **PR 4 — Travel/places.** `live_places` + `/t/[handle]` map,
   dashboard CRUD, KML import, publish.
5. **PR 5 — Remote-control UI polish.** Monitor panes, saved layouts,
   preview toggle, Viewer role.

Each PR is independently reviewable and shippable. Multi-instance
WebSocket/SSE fan-out needs a shared pub/sub (same caveat as the
existing chat relay); PRs 1–2 are single-instance.

## Open questions

- Twitch/Kick OAuth apps registered? Google-login fallback acceptable
  for PR 2?
- One handle per business, or per channel?
- Preview: JPEG thumbnails only, or WebRTC preview later?
- Stripe Connect payout/tax checklist for production (test mode until
  decided).
