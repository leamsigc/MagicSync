# Live Streaming & Unified Chat

The `packages/live` layer (`@local-monorepo/live`, `BaseLive`) is the cloud side
of MagicSync Live: live sessions, platform live-video creation, RTMPS ingest
destinations, a unified cross-platform live chat relay (SSE) and an OBS chat
overlay. It is API-only by design: there is no `/app/live` page and no rendered
route to screenshot.

## What you can do

- Create a live session for a business and attach one or more destinations.
- Create a Facebook Page live video or a YouTube live broadcast + stream and
  receive its RTMPS ingest coordinates once.
- Read one aggregated live chat stream across every platform the session is
  live on, or filter to a single platform.
- Embed the same chat in OBS with a short-lived overlay token.

## Where the endpoints are used

| Consumer | Auth | How it calls the API |
|---|---|---|
| MagicSync Live app / encoder clients | `x-api-key` (Better Auth API key created under **App → Keys**) | Key is bound to one business; `/api/v1/live/*` reads/writes only that business |
| MagicSync web app (signed-in user) | Better Auth session cookie | Passes `businessId` in body/query; ownership is resolved through `businessAccessService` |
| OBS browser source | Opaque overlay token (`ttlHours`, default 12 h, max 30 days) | `GET /overlay/chat/:token` and `GET /overlay/chat/:token/stream`; no session cookie needed |

`/api/v1/live` is exempted from the global auth middleware and guarded by
`packages/live/server/middleware/0002.live-auth.ts`. Every session and
destination read/write checks business ownership, and API keys are pinned to
their business.

## Provider roles, permissions and scopes

No special MagicSync role is required to call the live API: the caller must
either hold a business API key or be a member/owner of the business with a
session. The platform-side "role" that matters is the role the connecting user
holds on the Page/channel and the OAuth scopes consented when connecting.

### Facebook Pages (Facebook Live)

Source of truth: `packages/auth/lib/auth.ts` → `socialProviders.facebook.scope`.

| Scope | Why it is needed |
|---|---|
| `publish_video` | **Required to create a live video** (`POST /{page-id}/live_videos`). Needs Meta App Review **Advanced Access**; Business Verification required |
| `pages_manage_posts` | Page publishing permissions; also enable it in the Business Login configuration |
| `pages_read_engagement` | Read Page content and live-video comments (`GET /{live-video-id}/comments`) |
| `pages_show_list` | List the user's Pages during connect |
| `business_management` | Business Manager asset access |

**Connecting user's Page role.** The Facebook user who connects must have a
Page role that can manage content, normally **Page Admin** or **Page Editor**
(or Page access through Business Manager with the matching task). A user with
only analytics/advertising access cannot create a live video.

**How to add a role/scope when connecting to Facebook:**

1. Add the permission to the `socialProviders.facebook.scope` array in
   `packages/auth/lib/auth.ts` (and keep it in the table above in sync). The
   Facebook provider already requests `email`, `public_profile`, and the
   Page/Instagram scopes; `publish_video` was added for live creation.
2. In the [Facebook Developers dashboard](https://developers.facebook.com/):
   - **Facebook Login for Business → Configurations**: enable the same
     permission in the configuration allow-list (`NUXT_FACEBOOK_CONFIG_ID`).
     Meta never grants a permission that is not enabled here, even if the code
     requests it.
   - **App Review → Permissions and Features**: request `publish_video` with
     **Advanced Access** (and approve the other Page permissions used by the
     app). Business Verification is required for Advanced Access. While the app
     is in Development mode the permission only works for users with a role on
     the app.
3. Because Meta grants scopes at consent time only, every already-connected
   Facebook Page must **Disconnect + Connect** again under
   `/app/integrations` (the in-app Reconnect button only refreshes a token and
   cannot add scopes). Reconnecting also refreshes the stored Page token.
4. Verify the connection with the account picker:
   `GET /api/v1/live/accounts?platform=facebook` (as the business). Then create a
   live video through `POST /api/v1/live/sessions/:id/facebook/live-video` or the
   generic destinations endpoint with `platform: "facebook"`.
5. If Graph returns a permission error, check in order: Business Login
   configuration allow-list, App Review Advanced Access, app Live mode,
   connecting user's Page role, then whether the Page was reconnected.

The Facebook Graph version comes from `GRAPH_API_VERSION` (`v26.0`) in
`packages/shared/shared/platformConstants.ts`; `MAGICSYNC_GRAPH_VERSION` can
override it for a deployment. See [Facebook & Instagram Setup](/guide/facebook-instagram-integration)
for the rest of the Meta dashboard setup and token flow.

### YouTube Live

YouTube uses the existing incremental `youtube` OAuth provider (Google OAuth)
in `packages/auth/lib/auth.ts` with scopes:

- `openid`, `email`, `profile`
- `https://www.googleapis.com/auth/youtube.force-ssl` — creates broadcasts and
  streams, reads live chat messages, and replaces `youtube`, `youtube.upload`
  and `youtube.readonly`
- `https://www.googleapis.com/auth/yt-analytics.readonly` — windowed view
  analytics (separate Google API)

Prerequisites:

1. Enable **YouTube Data API v3** in the Google Cloud project (`NUXT_GOOGLE_CLIENT_ID`).
2. Connect a YouTube account under `/app/integrations` (Google OAuth consent).
   Existing connections must be reconnected if the scopes changed.
3. The channel must be eligible for live streaming: verify the account, wait
   out the initial 24-hour live activation period, and have no live-streaming
   restrictions or strikes. Google OAuth verification is needed for external
   production users.

Creation flow (`POST /api/v1/live/sessions/:id/youtube/live-video` or
`platform: "youtube"` on destinations):

1. `POST https://www.googleapis.com/youtube/v3/liveBroadcasts?part=snippet,status,contentDetails`
   creates a public broadcast with auto-start/auto-stop enabled.
2. `POST https://www.googleapis.com/youtube/v3/liveStreams?part=snippet,cdn,contentDetails`
   creates the RTMPS stream and returns its ingestion address + stream name.
3. `POST https://www.googleapis.com/youtube/v3/liveBroadcasts/bind?id=…&part=id,contentDetails&streamId=…`
   binds the stream to the broadcast.
4. The response returns the RTMPS URL and stream key **once** for the encoder.
   The key is stored encrypted and never listed again.
5. The chat relay resolves `liveChatId` from `liveBroadcasts?part=snippet&id=…`
   and polls `liveChatMessages` (`liveChat/messages`) with a page-token cursor.

YouTube quota usage matters: creating live resources and polling live chat both
consume Data API quota, and chat polling runs every
`MAGICSYNC_LIVE_CHAT_POLL_MS` (default 3000 ms).

### TikTok

TikTok's public OAuth/content APIs do not expose live-stream creation or live
chat reading for standard third-party clients; those require approved TikTok
Live partner/program access. The layer therefore does not call undocumented
endpoints:

- `POST /api/v1/live/sessions/:id/tiktok/live-video` and destination creation
  with `platform: "tiktok"` return **501** with a clear message.
- To stream to TikTok today, obtain the RTMPS URL and stream key from TikTok
  Live Studio / your encoder and attach a **`custom`** destination (see below).
  Once approved for TikTok's Live API, implement the partner client in
  `packages/live/server/services/tiktok-live.service.ts` and adjust the route.

### Custom RTMPS destinations

`platform: "custom"` accepts `rtmpUrl`, `streamKey` and optional `accountName`
for any provider (TikTok Live Studio, a hardware encoder, another RTMP target).
No external creation call is made; the stream key is encrypted at rest and the
`ingest` object is returned only in the creation response.

## Endpoints

All endpoints are under `/api/v1/live` unless noted.

| Method | Path | Notes |
|---|---|---|
| `POST` | `/sessions` | Create a session (`businessId`, `title`, optional `metadata`) |
| `GET` | `/sessions?businessId=` | List the business sessions |
| `GET` | `/sessions/:id` | Session + destinations (no secrets) |
| `POST` | `/sessions/:id/start` | Mark live and start chat polling; re-arming a live session is allowed |
| `POST` | `/sessions/:id/end` | End session and destinations, stop relay; idempotent |
| `GET` | `/accounts?platform=` | Connected accounts for the business; never returns tokens |
| `POST` | `/sessions/:id/destinations` | Attach destination (`platform`: `facebook`, `youtube`, `tiktok`, `custom`) |
| `GET` | `/sessions/:id/destinations` | List destinations without encrypted keys or stream keys |
| `DELETE` | `/sessions/:id/destinations/:destinationId` | Detach and reconcile relay timers |
| `POST` | `/sessions/:id/facebook/live-video` | Explicit Facebook Page live creation |
| `POST` | `/sessions/:id/youtube/live-video` | Explicit YouTube broadcast/stream creation |
| `POST` | `/sessions/:id/tiktok/live-video` | Returns 501 with the TikTok Live partner limitation |
| `GET` | `/sessions/:id/chat` | **SSE** unified chat stream |
| `GET` | `/sessions/:id/chat/history` | REST history (same platform filter rules) |
| `GET` | `/sessions/:id/chat/status` | Session status, destination statuses and relay pollers/subscribers |
| `POST` | `/sessions/:id/chat/overlay` | Rotate overlay token and return token, expiry and URL |
| `GET` | `/overlay/chat/:token` | Public transparent OBS browser-source HTML |
| `GET` | `/overlay/chat/:token/stream` | Token-gated SSE for the overlay |

Adding a destination to an ended session is rejected with `409`. Deleting a
destination while live reconciles the relay timers without dropping active SSE
subscribers.

### Unified chat filter (`GET /sessions/:id/chat`)

`platform` query behavior:

- **Omitted, empty, whitespace, or `ALL` (any case)** → aggregate messages from
  every platform the session is live on.
- **One platform** (`facebook`, `youtube`, `tiktok`, case-insensitive) → only
  that platform's messages.

SSE responses are `text/event-stream`, replay the most recent history (up to
50 messages), then emit new messages live. Each `data:` JSON event is:

```json
{
  "id": "uuid",
  "sessionId": "uuid",
  "platform": "facebook",
  "externalId": "comment-id",
  "authorId": "user-id",
  "authorName": "Viewer Name",
  "message": "Hello from the stream",
  "createdAt": "2026-12-18T10:00:00.000Z",
  "receivedAt": "2026-12-18T10:00:01.000Z"
}
```

`/chat/history` accepts the same `platform` filter plus `limit` (1–200) and
returns the same normalized messages in arrival order.

### How the unified relay works

1. When a session is live, `live-chat-relay.service.ts` loads every active
   destination (`ready`/`live`) for `facebook`, `youtube` and `tiktok`.
2. One unref'd timer per destination polls the provider (default 3000 ms;
   `MAGICSYNC_LIVE_CHAT_POLL_MS`), with a per-destination poll guard so slow
   polls never overlap.
3. Provider comments are normalized and inserted into `live_chat_messages` with
   a unique index on `(session_id, platform, external_id)`, so retries and page
   overlaps dedupe safely.
4. New rows fan out to every SSE subscriber (the app stream and the OBS overlay).
   Chat poll cursors live in `live_chat_poll_state` per session + platform.
5. Ending a session stops all timers; removing a destination while live
   reconciles timers for the remaining destinations.

Process-local limitation: timers and SSE subscribers live in the Nitro server
process. A multi-instance deployment needs a shared pub/sub or job queue for
chat polling and fan-out.

## Quick API walkthrough

```bash
BASE=http://localhost:3000
KEY=your-business-api-key   # x-api-key, created under App -> Keys

# 1. Create a live session
SESSION=$(curl -s -X POST "$BASE/api/v1/live/sessions" \
  -H "x-api-key: $KEY" -H 'content-type: application/json' \
  -d '{"title":"Match day"}' | jq -r .id)

# 2. Find a connected account
curl -s "$BASE/api/v1/live/accounts?platform=facebook" -H "x-api-key: $KEY"

# 3. Create a Facebook live video (or POST .../youtube/live-video)
curl -s -X POST "$BASE/api/v1/live/sessions/$SESSION/facebook/live-video" \
  -H "x-api-key: $KEY" -H 'content-type: application/json' \
  -d '{"socialAccountId":"sma_...","title":"Match day live"}'
# -> destination (no secret) + ingest { rtmpUrl, streamKey } returned once

# 4. Go live (starts chat polling)
curl -s -X POST "$BASE/api/v1/live/sessions/$SESSION/start" -H "x-api-key: $KEY"

# 5. Unified SSE chat across all live platforms
curl -N "$BASE/api/v1/live/sessions/$SESSION/chat" -H "x-api-key: $KEY"
curl -N "$BASE/api/v1/live/sessions/$SESSION/chat?platform=ALL" -H "x-api-key: $KEY"
curl -N "$BASE/api/v1/live/sessions/$SESSION/chat?platform=facebook" -H "x-api-key: $KEY"

# 6. OBS overlay URL (rotate token)
curl -s -X POST "$BASE/api/v1/live/sessions/$SESSION/chat/overlay" \
  -H "x-api-key: $KEY" -H 'content-type: application/json' -d '{"ttlHours":12}'

# 7. End the session
curl -s -X POST "$BASE/api/v1/live/sessions/$SESSION/end" -H "x-api-key: $KEY"
```

## Troubleshooting

| Symptom | Check |
|---|---|
| Facebook live creation fails with permission error | `publish_video` enabled in the Business Login configuration and approved with Advanced Access; app in Live mode for non-testers; Page reconnected after the scope was added; connecting user is Page Admin/Editor |
| Facebook live creation fails with Page token error | Disconnect + reconnect the Page (Reconnect only refreshes tokens and does not add missing scopes) |
| YouTube returns `403` or `insufficientPermissions` | Account connected through the `youtube` provider (not plain Google login); `youtube.force-ssl` granted; reconnect if the scope changed |
| YouTube live creation returns quota or live eligibility errors | YouTube Data API v3 enabled; channel live streaming activated and not restricted; check quota usage |
| YouTube chat returns no messages right after creation | `liveChatId` is only available once the broadcast has an active live chat; the relay resolves/caches it on later polls |
| TikTok creation returns 501 | Expected: no public TikTok Live creation/chat API for standard OAuth; use a `custom` RTMPS destination until TikTok Live partner access is available |
| SSE shows nothing for `platform=facebook` but `ALL` works | No Facebook destination is active/live for that session, or the filter casing/value is not `facebook`/`youtube`/`tiktok` |
| Overlay URL stops working after calling `/chat/overlay` again | Creating a new overlay token rotates (revokes) the previous token for that session; update the OBS browser source |

## Verification

- E2E: `packages/site/tests/e2e/verify-platform-live.spec.ts` covers anonymous
  refusal, business gate, full lifecycle, idempotent end, unified history
  aggregation for empty/`ALL` and per-platform filters, SSE aggregation/filtering,
  ended-session destination rejection and secret redaction. It never calls
  external Facebook/YouTube/TikTok APIs and uses throwaway users only.
- Live layer doctor: `pnpm dlx vite-doctor packages/live` is clean and
  `pnpm audit:layers` passes.
- No screenshots exist for this surface because it is API-only by design.
