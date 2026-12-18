# @local-monorepo/live — MagicSync Live cloud layer

Cloud side of the MagicSync Live integration: live sessions, platform
live-video creation, ingest destinations, the unified chat relay (SSE) and the
OBS chat overlay. Composed by the site (`@local-monorepo/live` in
`packages/site/nuxt.config.ts`). Full setup, roles and endpoint guide:
`packages/doc/guide/live-streaming.md`.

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
| GET | `/api/v1/live/accounts` | Connected accounts for the API key's business (`?platform=facebook|youtube|tiktok`) — account picker |
| GET | `/api/v1/live/sessions/:id/destinations` | List destinations (no keys) |
| POST | `/api/v1/live/sessions/:id/destinations` | Attach a destination; Facebook/YouTube create the live video and return the ingest once. TikTok returns a documented 501 limitation. |
| DELETE | `/api/v1/live/sessions/:id/destinations/:destinationId` | Detach |
| POST | `/api/v1/live/sessions/:id/facebook/live-video` | Explicit Facebook live video creation |
| POST | `/api/v1/live/sessions/:id/youtube/live-video` | Explicit YouTube live broadcast/stream creation |
| POST | `/api/v1/live/sessions/:id/tiktok/live-video` | TikTok creation endpoint (returns 501: no public standard Live API) |
| GET | `/api/v1/live/sessions/:id/chat` | SSE unified chat (`?platform=facebook|youtube|tiktok`; omit/empty/`ALL` aggregates every platform) |
| GET | `/api/v1/live/sessions/:id/chat/history` | REST history (same platform filter rules as SSE) |
| GET | `/api/v1/live/sessions/:id/chat/status` | Session/destination/relay status |
| POST | `/api/v1/live/sessions/:id/chat/overlay` | Create an overlay token + URL |
| GET | `/overlay/chat/:token` | Public OBS browser-source HTML |
| GET | `/overlay/chat/:token/stream` | Token-gated SSE for the overlay |

## Environment

| Variable | Default | Purpose |
| --- | --- | --- |
| `MAGICSYNC_GRAPH_VERSION` | `v26.0` (`GRAPH_API_VERSION`) | Facebook Graph API version (env override supported) |
| `MAGICSYNC_LIVE_CHAT_POLL_MS` | `3000` | Live comment/chat poll interval |

## Platform behavior

### Facebook
- Uses the connected Facebook Page token (encrypted at rest) created by the connect layer.
- Creates a live video via Graph `POST /{page-id}/live_videos` and reads comments via `GET /{live-video-id}/comments`.
- Required Page permissions/scopes: `pages_show_list`, `pages_read_engagement` (comments), `pages_manage_posts` and `publish_video` (live video creation; `publish_video` needs Meta App Review Advanced Access, and existing connected Pages must disconnect + reconnect after adding it).

### YouTube
- Uses the connected `youtube` social account OAuth access token (encrypted at rest).
- Creates a live broadcast + live stream and binds them via YouTube Data API v3:
  - `POST https://www.googleapis.com/youtube/v3/liveBroadcasts?part=snippet,status,contentDetails`
  - `POST https://www.googleapis.com/youtube/v3/liveStreams?part=snippet,cdn,contentDetails`
  - `POST https://www.googleapis.com/youtube/v3/liveBroadcasts/bind?id=...&part=id,contentDetails&streamId=...`
- Reads chat via:
  - `GET https://www.googleapis.com/youtube/v3/liveBroadcasts?part=snippet&id=...` (resolve/cache `liveChatId`)
  - `GET https://www.googleapis.com/youtube/v3/liveChat/messages?liveChatId=...&part=snippet,authorDetails&pageToken=...`
- Required Google OAuth scope: `https://www.googleapis.com/auth/youtube.force-ssl` (current connect scope). The account must have access to a YouTube channel.

### TikTok
- No public TikTok Live video creation or live chat read API is available for standard OAuth clients/scopes used by this integration.
- The TikTok destination creation endpoints return `501` with a clear message: use approved TikTok Live partner/program access for API-driven ingest, or add a `custom` RTMPS destination.
- Chat polling for TikTok is implemented as a safe no-op; it does not invent unofficial endpoints.

## Unified chat

- `GET /chat` (SSE) and `GET /chat/history` accept `?platform=`.
- Missing, empty, whitespace, or `ALL` (case-insensitive) means aggregate every platform.
- A specific platform value is case-normalized and filters results.
- SSE history replay and live subscription use the same filter.
- Aggregated history is returned in arrival order (`receivedAt` ascending).

## Limitations / next steps

- Facebook and YouTube live creation + chat polling are implemented. Instagram still needs live video/comment API support (or a custom RTMPS destination).
- TikTok requires approved partner/program Live API access before API-driven creation/chat can be implemented.
- The relay timers live in the Nitro process; a multi-instance deployment needs a shared pub/sub (or a job queue) instead.
- The overlay HTML is intentionally minimal; it is a transparent browser-source page, not a configurable widget.
- Migration: `packages/db/db/migrations/0015_live_tables.sql` (journal entry 15).
