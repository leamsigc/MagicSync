# MagicSync Live — Cloud Integration PRD

Status: draft, implemented on `feature/live-layer`.

## 1. Summary

MagicSync Live is a local-first mobile/desktop live-production app: phones film,
a director cuts the show, and the program (with the score bug and graphics burned
in) is recorded locally and published to RTMP/RTMPS. This PRD covers the
**optional cloud integration** in the MagicSync project: creating platform live
videos, providing ingest coordinates, aggregating live comments into one chat
view, and exposing an OBS chat-overlay URL.

Local-first is non-negotiable: recording, manual RTMP/RTMPS destinations and the
whole production flow must keep working with no MagicSync account.

## 2. Goals

- One-click Facebook live video creation for a connected Page; return the RTMP(S)
  ingest so the app never needs a manually pasted key.
- A unified, **view-only** chat feed (Facebook first, TikTok later) delivered to
  the app and to a public OBS browser-source overlay.
- Reuse MagicSync auth (Better Auth) and the existing social-account OAuth
  (Page tokens, refresh, health).
- Keep every cloud call optional and non-blocking for the production.

## 3. Non-goals (v1)

- Replying, moderation (delete/hide/block), pinned messages — view-only.
- TikTok/Instagram/YouTube live-video creation (custom RTMPS is the fallback).
- Multi-tenant chat storage beyond the session cache.
- Cloud control of the local production (scores, cuts) — that stays local.

## 4. Auth

| Caller | Credential | Notes |
| --- | --- | --- |
| MagicSync Live app | `x-api-key` (Better Auth API key) | Created in the web app under App → Keys. Scoped to a business. |
| Web app / admin | Better Auth session cookie | Passes `businessId`; ownership checked by `businessAccessService`. |
| OBS overlay | Opaque overlay token in the URL | Expiring; only grants read of that session's chat. |

`/api/v1/live` is exempted from the global session gate and guarded by the
layer middleware (`0002.live-auth.ts`). The overlay routes live outside `/api`
and are token-gated.

## 5. Endpoints

### Sessions

`POST /api/v1/live/sessions`
```json
{ "title": "Lions vs Tigers", "businessId": "optional for API keys",
  "metadata": { "localSessionId": "session_demo", "sport": "football" } }
```
`GET /api/v1/live/sessions?businessId=` — list, newest first.
`GET /api/v1/live/sessions/:id` — session + destinations (no stream keys).
`POST /api/v1/live/sessions/:id/start` — status `live`, starts the chat relay.
`POST /api/v1/live/sessions/:id/end` — status `ended`, stops the relay, marks
destinations ended.

### Accounts

`GET /api/v1/live/accounts?platform=facebook` — the social accounts connected in
MagicSync for the API key's business. Returns `{ id, platform, accountId,
accountName, isActive, tokenExpiresAt }`; tokens are never exposed. This is the
account picker for "where do I go live?".

### Connect (browser handoff)

The app never pastes an API key by hand: it opens the browser, the user
signs in and picks a business, and the key is handed back through a
one-time handoff. The key is **never** put in a URL or written to a log.

`POST /api/v1/live/connect` — session-authenticated (Better Auth cookie;
the live middleware also accepts API keys, but this handler requires a
session via `checkUserIsLogin`). Body:
```json
{ "businessId": "...", "name": "MagicSync Live", "state": "<app-generated 32-byte hex>" }
```
`name` defaults to `"MagicSync Live"` and the key expires after 90 days.
Ownership is checked with `requireBusinessOwner`; the business org is
resolved/created via `businessOrgService` and the key is created with
`apiKeyService.createApiKey`. The response **does not contain the key**:
```json
{ "handoffId": "...", "businessId": "...", "businessName": "...",
  "keyId": "...", "expiresAt": "..." }
```
`state` is the app-generated 32-byte random hex string the picker page
received in its own query string; it is stored as the expected state for
the handoff. When omitted, the server generates one and returns it in the
response.

The picker page (`/app/connect-live?state=...`) then redirects the
browser to the app:
```
magicsync://connect?handoff=<handoffId>&state=<state>
```
Only the handoff id and state travel in the deep link — never the key.

`POST /api/v1/live/connect/redeem` — public (no session; exempted in
`0002.live-auth.ts`). Body: `{ "handoffId": "...", "state": "..." }`.
The `state` must exactly match the stored expected state (constant-time
comparison; 403 on mismatch, and the row is kept so a guessing attempt
cannot burn the legitimate handoff). On success the key is returned
**once** and the handoff row is deleted:
```json
{ "key": "...", "businessId": "...", "businessName": "...", "keyId": "..." }
```
Expired handoffs (past `expiresAt`, 5-minute TTL) are deleted and return
410; unknown ids return 404. Replay after a successful redeem returns
404 because the row is gone.

Security model: Better Auth hashes stored API keys, so the server cannot
recover the plaintext later — the handoff row therefore stores it, but
only for 5 minutes, single-use, under a 256-bit random hex id, deleted on
redeem/expire, and never logged. The `state` binds the redeem to the app
instance that started the flow.

### Destinations

`POST /api/v1/live/sessions/:id/destinations`
```json
{ "platform": "facebook", "socialAccountId": "sa_123" }
```
Response (the ingest is returned **once**):
```json
{ "destination": { "id": "...", "platform": "facebook", "status": "ready",
    "liveVideoId": "1234567890", "rtmpUrl": "rtmps://live-api-s.facebook.com:443/rtmp/" },
  "ingest": { "rtmpUrl": "rtmps://live-api-s.facebook.com:443/rtmp/", "streamKey": "FB-..." } }
```
- `facebook`: creates the Page live video via `POST /{page-id}/live_videos`
  (`status=LIVE_NOW`), stores the live video id and the AES-GCM-encrypted key.
- `custom`: requires `rtmpUrl` + `streamKey` (any RTMP/RTMPS server).
- `youtube|instagram|tiktok`: `501` until their live APIs are wired.

`GET /api/v1/live/sessions/:id/destinations` — no secrets.
`DELETE /api/v1/live/sessions/:id/destinations/:destinationId`.
`POST /api/v1/live/sessions/:id/facebook/live-video` — explicit Facebook
creation (`socialAccountId` required).

### Chat

`GET /api/v1/live/sessions/:id/chat?platform=facebook` — SSE. Replays the last
50 messages, then streams new ones:
```
data: {"id":"...","sessionId":"...","platform":"facebook","externalId":"...",
      "authorId":"...","authorName":"Ada","message":"Go Lions!",
      "createdAt":"2026-12-10T10:00:00.000Z","receivedAt":"..."}
```
`GET /api/v1/live/sessions/:id/chat/history?limit=50&platform=facebook`.
`GET /api/v1/live/sessions/:id/chat/status` — session status, destinations,
relay polling/subscriber counts.

### Views / overlay

The app consumes the JSON/SSE chat directly and renders its own chat panel plus
an optional app-native **Chat overlay** graphic that is burned into the program
and the recorded master. The HTML endpoints below are **optional**: they exist
for OBS or a separate browser screen and are not required for app-driven
productions.

`POST /api/v1/live/sessions/:id/chat/overlay` `{ "ttlHours": 12 }`
```json
{ "token": "...", "expiresAt": "...", "url": "https://.../overlay/chat/<token>" }
```
`GET /overlay/chat/:token` — transparent HTML browser source (EventSource,
newest 12 messages, author in accent color).
`GET /overlay/chat/:token/stream` — token-gated SSE.

## 6. Data model

| Table | Purpose |
| --- | --- |
| `live_sessions` | business/user, title, status, metadata, started/ended |
| `live_destinations` | session, platform, social account, live video id, RTMPS URL, encrypted stream key, status, last error |
| `live_chat_messages` | normalized comments; unique `(session, platform, externalId)` |
| `live_chat_poll_state` | per-session/platform comment cursor |
| `live_overlay_tokens` | overlay token, session, expiry |
| `live_connect_handoffs` | one-time browser-connect handoff: 256-bit id, key id, business, plaintext key (5-minute TTL, single-use, deleted on redeem/expire — see Connect), expected state, expiry |

Migration: `packages/db/db/migrations/0015_live_tables.sql` (`live_connect_handoffs` is added by `0017_live_connect_handoff.sql`).

## 7. Chat relay

- Poll `GET /{live-video-id}/comments?order=reverse_chronological&live_filter=no_filter`
  every `MAGICSYNC_LIVE_CHAT_POLL_MS` (default 3000 ms).
- Normalize `{ id, message, from{id,name}, created_time }`; insert with
  `onConflictDoNothing` (dedupe by external id); fan out to SSE subscribers.
- Cursor is the newest `created_time`; failures are logged and retried on the
  next tick.
- One timer per platform per session; timers live in the Nitro process (shared
  pub/sub is required for multi-instance deployments).

## 8. Client behavior (MagicSync Live app)

- Settings → MagicSync cloud: **default base URL `https://magicsync.dev/`**, one
  editable field so a self-hosted instance can be used; API key in the platform
  secure store; "Test connection".
- Connect: generate a 32-byte random hex `state`, open
  `/app/connect-live?state=<state>` in the browser; on the
  `magicsync://connect?handoff=<id>&state=<state>` deep link, redeem the
  handoff (`POST /api/v1/live/connect/redeem`) once and store the returned
  key in the platform secure store. The key never appears in a URL.
- Creating a session/live when connected and enabled asks "Where do you want to
  go live?": the app fetches `GET /api/v1/live/accounts`, shows the connected
  accounts (Facebook Pages), lets the user pick one, and asks for the **live
  title and description**. It then creates the cloud session and the Facebook
  destination; the response's ingest (`rtmpUrl` + `streamKey`) is used to
  publish. If no account is connected, show "Connect a Page in MagicSync" with
  a link.
- After publishing starts, mark the cloud session live
  (`POST /sessions/:id/start`) so the chat relay and overlay work.
- Not connected: local recording + manual RTMP/custom destination, chat shows
  "Connect MagicSync to see live chat". Streaming never blocks on the cloud.

## 9. External requirements

| Requirement | Needed for |
| --- | --- |
| Meta app + Facebook Login + Page token with `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`; App Review | Page live video creation + comment reading |
| TikTok Live API access (or bridge) | TikTok chat |
| Google OAuth + YouTube Data API v3 (audit) | YouTube live video creation (future) |
| `NUXT_PUBLISH_SECRET` | Stream-key encryption at rest |

## 10. Acceptance criteria

1. With a connected Facebook Page, creating a destination returns a valid RTMPS
   ingest and the app publishes successfully.
2. Comments written on the live video appear in the app's chat within the poll
   interval and, when the app-native chat overlay is enabled, in the program and
   the recorded master.
3. The optional OBS overlay URL works in a browser source without a MagicSync
   session.
4. Ending the session stops polling and marks destinations ended.
5. With MagicSync disconnected, the app still records and publishes manually;
   no cloud error blocks the production.
6. `x-api-key` calls cannot read another business's sessions.

## 11. Rollout

1. Merge `feature/live-layer` after review + Nuxt build/CI.
2. Run migration `0015_live_tables.sql` and set `NUXT_PUBLISH_SECRET`.
3. Configure the Meta app and connect the Page in the web app.
4. Ship the app-side connection behind the Settings switch (off by default).
