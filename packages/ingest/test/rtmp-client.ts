// Minimal synthetic RTMP client for tests: real loopback TCP, real
// handshake, real chunk framing via the server's own reader/writer.

import net from 'node:net'
import { ChunkReader, encodeMessage, parseCommand, MESSAGE_TYPES, type RtmpMessage } from '../src/rtmp.ts'
import { encodeAmf0, type Amf0Value } from '../src/amf0.ts'

export interface ReceivedCommand {
  message: RtmpMessage
  name: string
  txid: number
  args: Amf0Value[]
}

export class SyntheticClient {
  socket: net.Socket | null = null
  messages: RtmpMessage[] = []
  commands: ReceivedCommand[] = []
  handshake: { s0: number; s1: Buffer; s2: Buffer; c1: Buffer } | null = null
  closed = false
  private reader = new ChunkReader()
  private handshakeBuffer: Buffer = Buffer.alloc(0)
  private handshakeDone = false
  private waiters: Array<() => void> = []

  static async connect(port: number, host = '127.0.0.1'): Promise<SyntheticClient> {
    const client = new SyntheticClient()
    await new Promise<void>((resolve, reject) => {
      const socket = net.createConnection({ port, host })
      socket.once('error', reject)
      socket.once('connect', () => resolve())
      client.socket = socket
      socket.on('data', (chunk: Buffer) => client.onData(chunk))
      socket.on('close', () => {
        client.closed = true
        client.notify()
      })
      socket.on('error', () => {
        client.closed = true
        client.notify()
      })
    })
    // C0 + C1.
    const c1 = Buffer.alloc(1536)
    c1.writeUInt32BE(0, 0)
    c1.writeUInt32BE(0, 4)
    for (let i = 8; i < c1.length; i++) c1[i] = i & 0xff
    client.handshakeBuffer = Buffer.alloc(0)
    client.socket!.write(Buffer.concat([Buffer.from([3]), c1]))
    const deadline = Date.now() + 3000
    while (!client.handshakeDone) {
      if (Date.now() > deadline) throw new Error('handshake timed out')
      await new Promise((r) => setTimeout(r, 5))
    }
    // Store the C1 we sent for S2-echo assertions.
    if (client.handshake) client.handshake.c1 = c1
    return client
  }

  private notify(): void {
    const waiters = this.waiters
    this.waiters = []
    for (const waiter of waiters) waiter()
  }

  private onData(chunk: Buffer): void {
    if (!this.handshakeDone) {
      this.handshakeBuffer = this.handshakeBuffer.length ? Buffer.concat([this.handshakeBuffer, chunk]) : Buffer.from(chunk)
      if (this.handshakeBuffer.length < 1 + 1536 + 1536) return
      const s0 = this.handshakeBuffer[0]!
      const s1 = Buffer.from(this.handshakeBuffer.subarray(1, 1 + 1536))
      const s2 = Buffer.from(this.handshakeBuffer.subarray(1 + 1536, 1 + 1536 + 1536))
      this.handshake = { s0, s1, s2, c1: Buffer.alloc(0) }
      this.handshakeDone = true
      // C2 echoes S1.
      this.socket?.write(Buffer.from(s1))
      const rest = this.handshakeBuffer.subarray(1 + 1536 + 1536)
      this.handshakeBuffer = Buffer.alloc(0)
      if (rest.length > 0) {
        for (const message of this.reader.push(Buffer.from(rest))) this.record(message)
      }
      return
    }
    for (const message of this.reader.push(chunk)) this.record(message)
  }

  private record(message: RtmpMessage): void {
    this.messages.push(message)
    if (message.type === MESSAGE_TYPES.command) {
      const parsed = parseCommand(message.payload)
      if (parsed) this.commands.push({ message, name: parsed.name, txid: parsed.txid, args: parsed.args })
    }
    this.notify()
  }

  async waitFor(
    predicate: (command: ReceivedCommand) => boolean,
    timeoutMs = 3000,
  ): Promise<ReceivedCommand> {
    const deadline = Date.now() + timeoutMs
    for (;;) {
      const found = this.commands.find(predicate)
      if (found) return found
      if (this.closed && Date.now() > deadline - 100) break
      if (Date.now() > deadline) throw new Error('waitFor timed out')
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 10)
        this.waiters.push(() => {
          clearTimeout(timer)
          resolve()
        })
      })
    }
    throw new Error('waitFor timed out (connection closed)')
  }

  async waitClosed(timeoutMs = 3000): Promise<void> {
    const deadline = Date.now() + timeoutMs
    while (!this.closed) {
      if (Date.now() > deadline) throw new Error('waitClosed timed out')
      await new Promise((r) => setTimeout(r, 10))
    }
  }

  sendMessage(type: number, streamId: number, timestamp: number, payload: Buffer, csid = 3): void {
    this.socket?.write(encodeMessage({ csid, type, streamId, timestamp, payload }))
  }

  sendCommand(name: string, txid: number, args: Amf0Value[], streamId = 0): void {
    const payload = Buffer.concat([encodeAmf0(name), encodeAmf0(txid), ...args.map((arg) => encodeAmf0(arg))])
    this.sendMessage(MESSAGE_TYPES.command, streamId, 0, payload)
  }

  async connectCommand(txid = 1): Promise<ReceivedCommand> {
    this.sendCommand('connect', txid, [
      { app: 'live', tcUrl: 'rtmp://127.0.0.1/live', type: 'noncore' },
      { client: 'synthetic-test' },
    ])
    return this.waitFor((c) => c.name === '_result' && c.txid === txid)
  }

  async createStream(txid = 2): Promise<number> {
    this.sendCommand('createStream', txid, [null])
    const result = await this.waitFor((c) => c.name === '_result' && c.txid === txid)
    return result.args[1] as number
  }

  async publish(key: string, streamId = 1, txid = 3): Promise<ReceivedCommand> {
    this.sendCommand('publish', txid, [`live/${key}`, 'live'], streamId)
    return this.waitFor(
      (c) =>
        c.name === 'onStatus' &&
        Array.isArray(c.args) &&
        typeof c.args[1] === 'object' &&
        c.args[1] !== null &&
        'code' in (c.args[1] as Record<string, unknown>),
      3000,
    )
  }

  async publishAndExpectStart(key: string): Promise<number> {
    await this.connectCommand()
    const streamId = await this.createStream()
    const status = await this.publish(key, streamId)
    const info = status.args[1] as Record<string, unknown>
    if (info.code !== 'NetStream.Publish.Start') {
      throw new Error(`expected Publish.Start, got ${String(info.code)}`)
    }
    return streamId
  }

  destroy(): void {
    this.socket?.destroy()
  }
}

export async function fetchWithTimeout(url: string, ms = 3000): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  try {
    return await fetch(url, { signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}
