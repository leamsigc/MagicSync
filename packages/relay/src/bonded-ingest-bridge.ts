/**
 * Connects a receiving `BondedUplink` to a normal single-path TCP ingest.
 *
 * Ported from `lib/core/networking/bonded_ingest_bridge.dart`.
 *
 * The bridge is the far end of the gateway phone's bonded uplink: it
 * reassembles the bytes from all legs and forwards them to an RTMP/RTMPS
 * ingest (or any other byte stream), then sends the ingest replies back over
 * the same bonded uplink. A stock RTMP server still sees one TCP connection;
 * the multi-path part ends here.
 */

import { createConnection, type Socket } from 'node:net'

import type { BondedUplink } from './bonded-uplink.ts'

export type IngestConnectFn = (host: string, port: number) => Promise<Socket>

export interface BondedIngestBridgeOptions {
  uplink: BondedUplink
  ingestHost: string
  ingestPort: number
  /** Test seam; defaults to a `net` connection with a connect timeout. */
  connect?: IngestConnectFn
  retryDelayMs?: number
  connectTimeoutMs?: number
}

export class BondedIngestBridge {
  readonly uplink: BondedUplink
  readonly ingestHost: string
  readonly ingestPort: number
  private connectFn?: IngestConnectFn
  private retryDelayMs: number
  private connectTimeoutMs: number

  private socket: Socket | null = null
  private unsubscribeInbound: (() => void) | null = null
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private running = false
  private connecting = false
  private lastErrorValue: string | null = null
  private bytesToIngestCount = 0
  private bytesFromIngestCount = 0
  private reconnectsCount = 0

  constructor(options: BondedIngestBridgeOptions) {
    this.uplink = options.uplink
    this.ingestHost = options.ingestHost
    this.ingestPort = options.ingestPort
    this.connectFn = options.connect
    this.retryDelayMs = options.retryDelayMs ?? 1000
    this.connectTimeoutMs = options.connectTimeoutMs ?? 5000
  }

  get isRunning(): boolean {
    return this.running
  }

  get isConnected(): boolean {
    return this.socket !== null
  }

  get lastError(): string | null {
    return this.lastErrorValue
  }

  get bytesToIngest(): number {
    return this.bytesToIngestCount
  }

  get bytesFromIngest(): number {
    return this.bytesFromIngestCount
  }

  get reconnects(): number {
    return this.reconnectsCount
  }

  async start(): Promise<void> {
    if (this.running) return
    this.running = true
    this.lastErrorValue = null
    this.unsubscribeInbound = this.uplink.onInbound((bytes) => this.toIngest(bytes))
    await this.connect()
  }

  async stop(): Promise<void> {
    this.running = false
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer)
      this.retryTimer = null
    }
    this.unsubscribeInbound?.()
    this.unsubscribeInbound = null
    this.socket?.destroy()
    this.socket = null
  }

  private toIngest(bytes: Uint8Array): void {
    if (!this.running || bytes.length === 0) return
    const socket = this.socket
    if (!socket) return
    this.bytesToIngestCount += bytes.length
    socket.write(bytes)
  }

  private fromIngest(bytes: Uint8Array): void {
    if (!this.running || bytes.length === 0) return
    this.bytesFromIngestCount += bytes.length
    void this.uplink.send(bytes).catch(() => {})
  }

  private async connect(): Promise<void> {
    if (!this.running || this.connecting) return
    this.connecting = true
    try {
      const socket = await withTimeout(
        this.connectFn
          ? this.connectFn(this.ingestHost, this.ingestPort)
          : defaultConnect(this.ingestHost, this.ingestPort, this.connectTimeoutMs),
        this.connectTimeoutMs,
      )
      if (!this.running) {
        socket.destroy()
        return
      }
      this.socket = socket
      this.lastErrorValue = null
      socket.on('data', (data: Buffer) => this.fromIngest(data))
      socket.on('error', (error: Error) => this.lost(socket, error))
      socket.on('close', () => this.lost(socket))
    } catch (error) {
      this.lastErrorValue = error instanceof Error ? error.message : String(error)
      this.scheduleReconnect()
    } finally {
      this.connecting = false
    }
  }

  private lost(socket: Socket, error?: Error): void {
    if (this.socket !== socket) return
    if (error) this.lastErrorValue = error.message
    this.socket = null
    socket.destroy()
    if (this.running) this.scheduleReconnect()
  }

  private scheduleReconnect(): void {
    if (!this.running || this.retryTimer !== null) return
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      this.reconnectsCount++
      void this.connect()
    }, this.retryDelayMs)
    this.retryTimer.unref?.()
  }
}

function defaultConnect(host: string, port: number, timeoutMs: number): Promise<Socket> {
  return new Promise<Socket>((resolve, reject) => {
    const socket = createConnection({ host, port })
    const cleanup = () => {
      socket.off('connect', onConnect)
      socket.off('error', onError)
    }
    const onConnect = () => {
      cleanup()
      // The timeout above was only for establishing the connection; an
      // idle ingest connection must not be killed by it later.
      socket.setTimeout(0)
      resolve(socket)
    }
    const onError = (error: Error) => {
      cleanup()
      socket.destroy()
      reject(error)
    }
    socket.once('connect', onConnect)
    socket.once('error', onError)
    socket.setTimeout(timeoutMs, () => {
      onError(new Error(`Timed out connecting to ${host}:${port}`))
    })
  })
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Ingest connect timed out')), timeoutMs)
      }),
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}
