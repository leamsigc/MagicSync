# @local-monorepo/ingest

Tier 2 RTMP ingest for MagicSync Live: a dependency-free Node/TypeScript
service that accepts RTMP publishes authenticated by stream key and replays
them as HTTP-FLV. No transcoding, no HLS, no database — media passes through
from publisher to subscriber as FLV tags.

Requires Node 26 (TypeScript is run natively; no build step and no
third-party dependencies — only `node:net`, `node:http`, `node:crypto`,
`node:test`, and `node:assert`).

## Run

```sh
cd packages/ingest
node src/ingest.ts --bind 0.0.0.0 --port 1935 --http-port 8080 --keys k1,k2
# or: npm start -- --keys k1,k2
```

CLI flags take precedence over environment variables. Both accept
`--flag value` and `--flag=value`.

| Flag | Env var | Default | Description |
| --- | --- | --- | --- |
| `--bind` | `MAGICSYNC_INGEST_BIND` | `0.0.0.0` | Address to listen on |
| `--port` | `MAGICSYNC_INGEST_PORT` | `1935` | RTMP (TCP) port |
| `--http-port` | `MAGICSYNC_INGEST_HTTP_PORT` | `8080` | HTTP-FLV port |
| `--keys` | `MAGICSYNC_INGEST_KEYS` | *(none)* | Comma-separated stream keys |

The server logs its listen addresses and key count on startup, then prints
`[ingest] stats clients=… streams=… bytes=…` every 5 seconds.

## Auth model

Keys are a static allowlist configured at startup. A publish is accepted
only if its stream key is in the list:

- With **no keys configured the server is fail-closed**: every publish is
  denied (`NetStream.Publish.Denied`, socket closed) and a warning is
  logged.
- A wrong key gets an error `onStatus` (`NetStream.Publish.Denied` /
  `NetStream.Publish.BadName`) and the socket is closed.
- Only one publisher may hold a key at a time; a second publish with the
  same key is rejected and the first publisher stays connected.
- There is no per-session or database-backed auth — the key is the whole
  credential, so treat keys as secrets and rotate them by restarting with
  a new `--keys` list.

Publishers send the key as the stream name, e.g.
`rtmp://host:1935/live/<key>` (ffmpeg uses the last path segment as the
key). Example:

```sh
ffmpeg -re -f lavfi -i testsrc=size=320x180:rate=10 \
  -f lavfi -i sine=frequency=440 \
  -c:v libx264 -preset ultrafast -c:a aac \
  -f flv rtmp://127.0.0.1:1935/live/k1
```

## Endpoints

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/health` | JSON `{ "ok": true, "streams": <active publisher count> }` |
| `GET` | `/live/<key>.flv` | HTTP-FLV playback for the publisher holding `<key>` |

HTTP-FLV details:

- Response headers: `Content-Type: video/x-flv`,
  `Access-Control-Allow-Origin: *`, `Cache-Control: no-cache`.
- Body: FLV header (`FLV`, version 1, flags `0x05`, dataOffset 9) plus an
  initial PreviousTagSize of 0, then FLV tags (audio 8, video 9, script
  data 18) each followed by a correct PreviousTagSize.
- New subscribers get a replay first — latest metadata, then audio/video
  sequence headers, then up to 512 buffered tags (~2 s) — followed by live
  tags.
- If no publisher holds the key, the request waits up to 5 seconds, then
  returns `404` JSON. When the publisher disconnects, open subscriber
  responses end cleanly. Subscribers whose socket buffer grows past
  1 MB are dropped.

## Wire summary

- `src/amf0.ts` — AMF0 encode/decode: number, boolean, string, object,
  null, undefined, ECMA array, strict array, long string, and the
  `0x00 0x00 0x09` object terminator.
- `src/rtmp.ts` — RTMP server handshake (S0/S1/S2 echoing C1, C2 consumed
  in either order), chunk reader/writer (chunk formats 0–3, csid 0/1/2
  extra bytes, extended timestamps, Set Chunk Size, per-csid state,
  TCP-split reassembly), and command handling for `connect`,
  `releaseStream`, `FCPublish`, `createStream`, `publish`,
  `deleteStream`/`closeStream`, and `_result` for other nonzero-txid
  commands. Media types 8/9/18/22 are handled, with aggregate (22)
  de-aggregation. Bandwidth/ack bookkeeping (Window Acknowledgement
  Size, Set Peer Bandwidth, Stream Begin, Acknowledgement) is included.
  `onStatus` is sent as `[null, {level, code, description}]` — ffmpeg
  skips the `null` before reading the info object.
- `src/stream-hub.ts` — key → publisher registry: socket, metadata,
  sequence headers, bounded tag ring, subscriber callbacks, counters,
  `connectedAt`; duplicate-key rejection and cleanup on disconnect.
- `src/ingest.ts` — TCP RTMP + HTTP servers, config parsing, FLV
  serving, and `startIngest(config)` (async; port `0` is supported for
  tests; the returned `RunningIngest` exposes `rtmpPort`/`httpPort`
  getters and `close()`).

## Tests

```sh
cd packages/ingest
node --test test/*.test.ts
```

27 tests across 7 suites, all passing (Node `v26.7.0`, ffmpeg `4.4.2`
present). The ffmpeg end-to-end test is skipped cleanly with
`t.skip('ffmpeg not on PATH')` when ffmpeg is missing; in this
environment it runs and passes, so no tests were skipped. Coverage:

- AMF0 round-trips, chunk reader/writer (128-byte splits, Set Chunk
  Size, formats 1/2/3, byte-by-byte), handshake.
- Publish flow with a synthetic RTMP client over real loopback TCP:
  right/wrong key, duplicate publisher, fail-closed, unknown commands.
- HTTP-FLV: header, tag order, PreviousTagSize, health, 404-after-wait,
  publisher-disconnect end.
- ffmpeg publishing end-to-end and serving FLV.

## Limitations / next steps

- No TLS/RTMPS — RTMP and HTTP are plaintext.
- No transcoding, no HLS/DASH, no recording.
- No per-session DB auth, key rotation, or expiry; keys are static and
  only change on restart.
- No native-player integration.
- No latency metrics or exposure beyond the 5-second stats log line.
- Single process, in-memory state: a restart drops all publishers and
  subscribers, and there is no clustering.
