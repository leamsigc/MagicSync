// MagicSync.dev Tier 2 RTMP ingest.
//
// TCP RTMP listener (publish only, stream-key auth) + HTTP-FLV playback.
// No transcoding, HLS, RTMPS/TLS, or per-session DB auth in this pass.

import { createServer as createHttpServer, type ServerResponse, type IncomingMessage } from 'node:http'
import { createServer as createTcpServer, type Server as TcpServer, type Socket } from 'node:net'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { RtmpConnection, MESSAGE_TYPES } from './rtmp.ts'
import { StreamHub, type MediaTag } from './stream-hub.ts'

export interface IngestConfig {
  bind: string
  port: number
  httpPort: number
  keys: string[]
}

export function parseConfig(argv: string[] = process.argv.slice(2), env: NodeJS.ProcessEnv = process.env): IngestConfig {
  const flags = new Map<string, string>()
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=')
      if (eq >= 0) flags.set(arg.slice(2, eq), arg.slice(eq + 1))
      else if (i + 1 < argv.length && !argv[i + 1]!.startsWith('--')) flags.set(arg.slice(2), argv[++i]!)
    }
  }
  const numberFrom = (flag: string, envName: string, fallback: number): number => {
    const raw = flags.get(flag) ?? env[envName]
    if (raw === undefined || raw === '') return fallback
    const value = Number(raw)
    if (!Number.isInteger(value) || value < 0 || value > 65535) {
      throw new Error(`Invalid port for --${flag} / ${envName}: ${raw}`)
    }
    return value
  }
  const keyList = (flags.get('keys') ?? env.MAGICSYNC_INGEST_KEYS ?? '')
    .split(',')
    .map((key) => key.trim())
    .filter(Boolean)
  return {
    bind: flags.get('bind') ?? env.MAGICSYNC_INGEST_BIND ?? '0.0.0.0',
    port: numberFrom('port', 'MAGICSYNC_INGEST_PORT', 1935),
    httpPort: numberFrom('http-port', 'MAGICSYNC_INGEST_HTTP_PORT', 8080),
    keys: keyList,
  }
}

export const FLV_HEADER = Buffer.from([
  0x46, 0x4c, 0x56, // "FLV"
  0x01, // version 1
  0x05, // flags: audio + video
  0x00, 0x00, 0x00, 0x09, // dataOffset 9
])

const PREVIOUS_TAG_SIZE_0 = Buffer.alloc(4)

export function buildFlvTag(type: number, timestamp: number, payload: Buffer): Buffer {
  const header = Buffer.alloc(11)
  header[0] = type
  header.writeUIntBE(payload.length, 1, 3)
  const ts = Math.max(0, Math.floor(timestamp))
  header.writeUIntBE(ts & 0xffffff, 4, 3)
  header[7] = (ts >> 24) & 0xff
  // Bytes 8-10: stream id 0.
  const previousTagSize = Buffer.alloc(4)
  previousTagSize.writeUInt32BE(11 + payload.length, 0)
  return Buffer.concat([header, payload, previousTagSize])
}

function writeFlvTag(res: ServerResponse, tag: MediaTag): boolean {
  if (typeIsFlvTag(tag.type)) {
    return res.write(buildFlvTag(tag.type, tag.timestamp, tag.payload))
  }
  // Aggregate tags reaching the HTTP layer should already have been
  // de-aggregated; drop anything that is not audio/video/script data.
  return true
}

function typeIsFlvTag(type: number): boolean {
  return type === MESSAGE_TYPES.audio || type === MESSAGE_TYPES.video || type === MESSAGE_TYPES.scriptData
}

export interface RunningIngest {
  hub: StreamHub
  rtmpServer: TcpServer
  httpServer: ReturnType<typeof createHttpServer>
  rtmpPort: number
  httpPort: number
  close: () => Promise<void>
}

const FLV_WAIT_MS = 5000
const SUBSCRIBER_BUFFER_LIMIT = 1_000_000

export async function startIngest(config: IngestConfig): Promise<RunningIngest> {
  const hub = new StreamHub()
  const allowedKeys = new Set(config.keys)
  if (config.keys.length === 0) {
    console.log('[ingest] WARNING: no stream keys configured; every publish will be denied (fail-closed)')
  }
  let rtmpConnections = 0
  let bytesSeen = 0

  const rtmpServer = createTcpServer((socket: Socket) => {
    rtmpConnections += 1
    socket.on('data', (chunk: Buffer) => {
      bytesSeen += chunk.length
    })
    new RtmpConnection(socket, {
      log: (message) => console.log(`[ingest] ${message}`),
      isKeyAllowed: (key) => allowedKeys.has(key),
      onPublish: (info) => {
        const state = hub.tryRegister(info.key, socket, { streamName: info.streamName, streamId: info.streamId })
        if (!state) return false
        console.log(`[ingest] publish start key=${info.key} stream=${info.streamName}`)
        return true
      },
      onMedia: (info) => {
        if (info.key) hub.handleMedia(info.key, { type: info.type, timestamp: info.timestamp, payload: info.payload })
      },
      onUnpublish: (key) => {
        if (key && hub.unregister(key, socket)) console.log(`[ingest] publish stop key=${key}`)
      },
      onClose: () => {
        rtmpConnections = Math.max(0, rtmpConnections - 1)
      },
    })
  })

  const httpServer = createHttpServer((req: IncomingMessage, res: ServerResponse) => {
    handleHttp(hub, req, res).catch((error: unknown) => {
      console.error('[ingest] HTTP error', error)
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: false, error: 'internal error' }))
    })
  })

  const statsTimer = setInterval(() => {
    console.log(
      `[ingest] stats clients=${rtmpConnections} streams=${hub.count} bytes=${bytesSeen}`,
    )
  }, 5000)
  statsTimer.unref?.()

  const close = async (): Promise<void> => {
    clearInterval(statsTimer)
    for (const state of hub.allPublishers()) {
      if (!state.socket.destroyed) state.socket.destroy()
    }
    await new Promise<void>((resolve) => {
      httpServer.close(() => resolve())
      setTimeout(resolve, 500).unref?.()
    })
    await new Promise<void>((resolve) => {
      rtmpServer.close(() => resolve())
      setTimeout(resolve, 500).unref?.()
    })
  }

  const listen = (server: TcpServer | ReturnType<typeof createHttpServer>, port: number): Promise<void> =>
    new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(port, config.bind, () => resolve())
    })
  await listen(rtmpServer, config.port)
  await listen(httpServer, config.httpPort)

  const running: RunningIngest = {
    hub,
    rtmpServer,
    httpServer,
    get rtmpPort() {
      const address = rtmpServer.address()
      return typeof address === 'object' && address ? address.port : config.port
    },
    get httpPort() {
      const address = httpServer.address()
      return typeof address === 'object' && address ? address.port : config.httpPort
    },
    close,
  }
  return running
}

async function handleHttp(hub: StreamHub, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost')
  if (req.method === 'GET' && url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ok: true, streams: hub.count }))
    return
  }

  const match = req.method === 'GET' ? /^\/live\/([^/]+)\.flv$/.exec(url.pathname) : null
  if (match) {
    const key = decodeURIComponent(match[1]!)
    await serveFlv(hub, key, res)
    return
  }

  res.writeHead(404, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({ ok: false, error: 'not found' }))
}

async function serveFlv(hub: StreamHub, key: string, res: ServerResponse): Promise<void> {
  // Wait briefly for a publisher, then 404 if none arrives.
  const deadline = Date.now() + FLV_WAIT_MS
  while (!hub.get(key)) {
    if (Date.now() >= deadline) {
      res.writeHead(404, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: false, error: `no publisher for stream "${key}"` }))
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
    if (res.destroyed) return
  }

  const subscriber = {
    write: (tag: MediaTag): boolean => {
      const socket = res.socket
      if (socket && socket.writableLength > SUBSCRIBER_BUFFER_LIMIT) {
        res.destroy()
        return false
      }
      writeFlvTag(res, tag)
      return true
    },
    onEnd: () => {
      if (!res.writableEnded && !res.destroyed) res.end()
    },
  }
  const subscription = hub.subscribe(key, subscriber)
  if (!subscription) {
    res.writeHead(404, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ok: false, error: `no publisher for stream "${key}"` }))
    return
  }
  res.on('close', subscription.unsubscribe)
  console.log(`[ingest] FLV subscriber connected key=${key}`)

  res.writeHead(200, {
    'Content-Type': 'video/x-flv',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-cache',
  })
  res.write(Buffer.concat([FLV_HEADER, PREVIOUS_TAG_SIZE_0]))
  for (const tag of subscription.replay) writeFlvTag(res, tag)
}

async function main(): Promise<void> {
  const config = parseConfig()
  const running = await startIngest(config)
  console.log(`[ingest] RTMP listening on ${config.bind}:${running.rtmpPort}`)
  console.log(`[ingest] HTTP listening on ${config.bind}:${running.httpPort}`)
  console.log(`[ingest] ${config.keys.length} stream key(s) configured`)
}

if (process.argv[1] && fileURLToPath(pathToFileURL(process.argv[1])) === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error('[ingest] fatal', error)
    process.exit(1)
  })
}
