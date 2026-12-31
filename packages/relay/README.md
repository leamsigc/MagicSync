# @local-monorepo/relay — MagicSync.dev gateway relay

The far end of the MagicSync Live app's **gateway phone** mode. The app
bonds its Wi-Fi and cellular links with a custom UDP protocol, sends the
reassembled RTMP bytes to this relay, and this relay forwards them as one
ordinary TCP connection to a normal ingest. A stock RTMP server still sees
a single TCP connection; the multi-path part ends here.

This package is a TypeScript/Node port of the Dart reference implementation
in `MagicSync-live` (`lib/core/networking/bonded_protocol.dart`,
`bonded_uplink.dart`, `bonded_leg_transport_io.dart`,
`bonded_ingest_bridge.dart`, and `tool/bonded_ingest_bridge.dart`).
Node 26 runs the `.ts` sources directly — there are no third-party
dependencies (only `node:dgram`, `node:net`, `node:test`, `node:assert`).

## Run it

```bash
pnpm --filter @local-monorepo/relay start -- \
  --bind 0.0.0.0 \
  --leg wifi:41000 \
  --leg cellular:41001 \
  --ingest 127.0.0.1:1935
```

Or directly:

```bash
node src/gateway-relay.ts \
  --bind 0.0.0.0 --leg wifi:41000 --leg cellular:41001 \
  --ingest 127.0.0.1:1935 [--retry-ms 1000]
```

| Flag | Default | Meaning |
| --- | --- | --- |
| `--bind` | `0.0.0.0` | Address the UDP legs listen on. |
| `--leg id:port` | *(required, repeatable)* | One UDP leg. The relay learns the sender's address from the first datagram on each leg. |
| `--ingest host:port` | *(required)* | TCP ingest (RTMP/RTMPS or any byte stream) to forward to. |
| `--retry-ms` | `1000` | Delay before reconnecting to the ingest after a drop. |
| `--help` / `-h` | | Print usage. |

The process logs each leg listener, a `forwarding bonded bytes to …` line,
and a stats line every 5 seconds (`to_ingest`, `from_ingest`, chunks,
delivered, FEC recoveries, retransmit recoveries, reconnects, leg count).
`SIGINT` stops the bridge and closes the uplink cleanly.

There is no environment configuration in this version — everything is
command-line. If deployment config is added later, document the env names
here first; do not invent them in Docker/compose files without a session
binding to configure.

## How the app points at it

The app's `GatewayBondingConfig` carries one `GatewayBondedPeer`
(`host` + `port`) per leg. Point each at this relay:

```text
wifiPeer     = { host: "<relay host>", port: 41000 }  // --leg wifi:41000
cellularPeer = { host: "<relay host>", port: 41001 }  // --leg cellular:41001
```

Bonded mode needs both legs; if either peer is missing or invalid the app
stays on the single-path relay instead. Leg ids are the strings passed to
`--leg` (`wifi`, `cellular` by convention); the sender sets its peer from
the config and the relay's `learnPeer` legs adopt the sender's ephemeral
address from the first datagram.

## Wire protocol (bonded)

Every packet is a 28-byte little-endian header followed by an opaque
payload, sent as one UDP datagram per leg:

| Offset | Size | Field |
| --- | --- | --- |
| 0 | 1 | magic `0xB0` |
| 1 | 1 | version `1` |
| 2 | 1 | kind: `0` data, `1` parity, `2` ack, `3` nack |
| 3 | 1 | flags — bit 0: retransmit |
| 4 | 4 | epoch (uint32, wraps) |
| 8 | 4 | seq (uint32) — chunk id / parity group start / ack-nack target |
| 12 | 8 | timestampUs (uint64, sender clock) |
| 20 | 2 | payloadLength (uint16) |
| 22 | 2 | groupSize (uint16) — parity members, else 0 |
| 24 | 4 | CRC-32 (IEEE, reflected poly `0xEDB88320`) over bytes 4..23 + payload |

Decoding is strict: short buffer, bad magic/version/kind, payload-length
mismatch, or CRC mismatch all decode to `null` and are counted as corrupt.
A parity payload is `groupSize` × 18-byte member records
`[seq u32][length u16][timestampUs u64][crc32 u32]`, followed by the XOR of
every member payload zero-padded to the longest member.

Reliability is in the bonded layer, not UDP: chunking (default 1000 bytes),
leg selection by health → weight → consecutive failures → id, one XOR
parity packet per group of 8, a bounded reorder buffer (256), NACK-driven
targeted retransmits (bounded history of 512, max 3 per sequence), and
epoch resets. Defaults live in `BondedUplinkConfig` in
`src/bonded-uplink.ts`; they match the Dart defaults exactly.

## Modules

| File | What it is |
| --- | --- |
| `src/bonded-protocol.ts` | `BondPacket` encode / strict `tryDecode`, `bondCrc32` / `bondCrc32Parts`. |
| `src/bonded-uplink.ts` | `BondedUplink` — sender + receiver, FEC, NACK/ACK, epochs, stats. Inject a `clock` for deterministic tests. |
| `src/bonded-udp-leg.ts` | `BondedUdpLeg` (`dgram`) — bind, `learnPeer`, `setPeer`, `send`, `subscribe` / `'bytes'` events, `close`. |
| `src/bonded-ingest-bridge.ts` | `BondedIngestBridge` — reassembled bytes → TCP ingest, replies back over the uplink, reconnect with retry. |
| `src/gateway-relay.ts` | CLI entry point (see above). |

## Tests

```bash
pnpm --filter @local-monorepo/relay test
# or
node --test test/*.test.ts
```

Covers the protocol codec (round-trip, golden bytes, corrupt rejection),
the uplink over in-memory legs (ordering, duplicates, FEC recovery,
retransmit recovery, epochs, bounded reorder buffer, failover, stats),
real UDP legs, and a loopback gateway test: two UDP legs + a fake TCP
ingest, byte-equality at the ingest, replies back over the bonded uplink,
and ingest disconnect/reconnect — both programmatically and as a spawned
CLI process.

## Limitations — not wired yet

This package is the **relay core only**. The following are explicitly out of
scope and are the next step:

- **Auth / streamer-key session binding.** Any sender that can reach a UDP
  leg port can publish into the relay's ingest. There is no dedicated,
  rotatable streamer key, no session token, and no binding between a
  session and a leg set.
- **Destination routing.** One relay process forwards to exactly one
  `--ingest host:port`. There is no per-session destination, key, or
  stream-name handling.
- **Default MagicSync.dev endpoints.** No cloud relay-session API exists
  yet that would hand the app its host + per-leg UDP ports, and no fixed
  leg priorities are provisioned server-side (v1 design: fixed leg
  priorities, included in SaaS).

Until those land, run this only on a trusted network (loopback / LAN /
private VPC), and treat the ingest target as sensitive. The next step is a
cloud relay-session API issuing a dedicated rotatable streamer key and
per-session leg endpoints, with the relay validating the session before
accepting bonded traffic.
