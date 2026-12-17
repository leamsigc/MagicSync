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

## Environment

| Variable | Default | Purpose |
| --- | --- | --- |
| `MAGICSYNC_GRAPH_VERSION` | `v25.0` | Facebook Graph API version |
| `MAGICSYNC_LIVE_CHAT_POLL_MS` | `3000` | Facebook comment poll interval |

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
- Migration: `packages/db/db/migrations/0015_live_tables.sql` (journal entry 15).
