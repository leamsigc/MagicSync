// RTMP v1 protocol helpers: handshake, chunk reader/writer, command handling
// and media framing. Node built-ins only.

import type { Socket } from 'node:net'
import { decodeAmf0All, encodeAmf0, type Amf0Value } from './amf0.ts'

export const HANDSHAKE_PACKET_SIZE = 1536
export const DEFAULT_CHUNK_SIZE = 128
export const MAX_CHUNK_SIZE = 1 << 24

export interface RtmpMessage {
  csid: number
  type: number
  streamId: number
  timestamp: number
  payload: Buffer
}

export const MESSAGE_TYPES = {
  chunkSize: 1,
  abort: 2,
  ack: 3,
  windowAckSize: 4,
  setPeerBandwidth: 5,
  streamBegin: 6,
  audio: 8,
  video: 9,
  scriptData: 18,
  command: 20,
  aggregate: 22,
} as const

// ---------- Handshake ----------

export function createS1(): Buffer {
  const packet = Buffer.alloc(HANDSHAKE_PACKET_SIZE)
  packet.writeUInt32BE(0, 0) // time
  packet.writeUInt32BE(0, 4) // zero
  // Remaining 1528 bytes stay zero (random fill is not required by servers
  // and keeps tests deterministic; clients echo it back in S2 anyway).
  return packet
}

export function buildHandshakeResponse(c1: Buffer): Buffer {
  if (c1.length !== HANDSHAKE_PACKET_SIZE) {
    throw new Error(`C1 must be ${HANDSHAKE_PACKET_SIZE} bytes, got ${c1.length}`)
  }
  const s0 = Buffer.from([3])
  const s1 = createS1()
  // S2 is an exact echo of C1.
  return Buffer.concat([s0, s1, Buffer.from(c1)])
}

// ---------- Chunk encoding ----------

function encodeBasicHeader(fmt: number, csid: number): Buffer {
  if (csid < 64) return Buffer.from([(fmt << 6) | csid])
  if (csid < 320) {
    const buf = Buffer.alloc(2)
    buf[0] = fmt << 6 // csid value 0 marker
    buf[1] = csid - 64
    return buf
  }
  if (csid < 65600) {
    const buf = Buffer.alloc(3)
    buf[0] = fmt << 6 // csid value 1 marker
    buf.writeUInt16BE(csid - 64, 1)
    return buf
  }
  const buf = Buffer.alloc(4)
  buf[0] = fmt << 6 // csid value 2 marker
  buf.writeUInt32BE(csid - 64, 1)
  return buf
}

function write24(buf: Buffer, offset: number, value: number): void {
  buf[offset] = (value >> 16) & 0xff
  buf[offset + 1] = (value >> 8) & 0xff
  buf[offset + 2] = value & 0xff
}

export interface EncodeMessageOptions {
  csid?: number
  type: number
  streamId?: number
  timestamp?: number
  payload: Buffer
  chunkSize?: number
}

export function encodeMessage(options: EncodeMessageOptions): Buffer {
  const csid = options.csid ?? 3
  const streamId = options.streamId ?? 0
  const timestamp = Math.max(0, Math.floor(options.timestamp ?? 0))
  const chunkSize = Math.max(1, options.chunkSize ?? DEFAULT_CHUNK_SIZE)
  const payload = options.payload

  // First chunk: fmt0 with the full message header.
  const header = Buffer.alloc(11)
  write24(header, 0, timestamp >= 0xffffff ? 0xffffff : timestamp)
  write24(header, 3, payload.length)
  header[6] = options.type
  header.writeUInt32LE(streamId, 7)
  const extended = timestamp >= 0xffffff ? Buffer.alloc(4) : null
  if (extended) extended.writeUInt32BE(timestamp, 0)

  const parts: Buffer[] = [encodeBasicHeader(0, csid), header]
  if (extended) parts.push(extended)

  let offset = 0
  while (offset < payload.length) {
    const slice = payload.subarray(offset, Math.min(payload.length, offset + chunkSize))
    if (offset === 0) {
      parts.push(Buffer.from(slice))
    } else {
      // Continuation: fmt3, with an extended timestamp when needed.
      parts.push(encodeBasicHeader(3, csid))
      if (extended) parts.push(Buffer.from(extended))
      parts.push(Buffer.from(slice))
    }
    offset += slice.length
  }
  if (payload.length === 0) {
    // A zero-length message still needs its (empty) first chunk.
  }
  return Buffer.concat(parts)
}

export const writeMessage = encodeMessage

// ---------- Chunk reader ----------

interface ChunkStreamState {
  timestamp: number
  delta: number
  length: number
  type: number
  streamId: number
  data: Buffer[]
  received: number
  incomplete: boolean
  hadExtendedTimestamp: boolean
  chunkRemaining: number
}

function freshState(): ChunkStreamState {
  return {
    timestamp: 0,
    delta: 0,
    length: 0,
    type: 0,
    streamId: 0,
    data: [],
    received: 0,
    incomplete: false,
    hadExtendedTimestamp: false,
    chunkRemaining: 0,
  }
}

export class ChunkReader {
  chunkSize = DEFAULT_CHUNK_SIZE
  private buffer: Buffer = Buffer.alloc(0)
  private streams = new Map<number, ChunkStreamState>()
  private pendingCsId: number | null = null

  push(data: Buffer): RtmpMessage[] {
    if (data.length === 0) return []
    this.buffer = this.buffer.length === 0 ? Buffer.from(data) : Buffer.concat([this.buffer, data])
    const messages: RtmpMessage[] = []
    let offset = 0

    const emitIfComplete = (csid: number, state: ChunkStreamState): void => {
      if (state.received < state.length) return
      const payload = state.data.length === 1 ? state.data[0]! : Buffer.concat(state.data)
      messages.push({ csid, type: state.type, streamId: state.streamId, timestamp: state.timestamp, payload })
      if (state.type === MESSAGE_TYPES.chunkSize && payload.length >= 4) {
        const next = payload.readUInt32BE(0)
        if (next >= 1 && next <= MAX_CHUNK_SIZE) this.chunkSize = next
      }
      state.data = []
      state.received = 0
      state.incomplete = false
      state.chunkRemaining = 0
    }

    while (offset < this.buffer.length) {
      // Resume a chunk whose payload was cut short by a TCP split: the
      // next bytes are payload, not a new header.
      if (this.pendingCsId !== null) {
        const state = this.streams.get(this.pendingCsId)!
        const take = Math.min(state.chunkRemaining, this.buffer.length - offset)
        if (take > 0) {
          state.data.push(Buffer.from(this.buffer.subarray(offset, offset + take)))
          state.received += take
          state.chunkRemaining -= take
          offset += take
        }
        if (state.chunkRemaining > 0) break
        const pendingCsId = this.pendingCsId
        this.pendingCsId = null
        emitIfComplete(pendingCsId, state)
        continue
      }

      const start = offset
      const firstByte = this.buffer[offset]!
      const fmt = firstByte >> 6
      let csid = firstByte & 0x3f
      let headerLength = 1
      if (csid === 0) {
        if (offset + 2 > this.buffer.length) break
        csid = this.buffer[offset + 1]! + 64
        headerLength = 2
      } else if (csid === 1) {
        if (offset + 3 > this.buffer.length) break
        csid = this.buffer.readUInt16BE(offset + 1) + 64
        headerLength = 3
      } else if (csid === 2) {
        if (offset + 4 > this.buffer.length) break
        csid = ((this.buffer[offset + 1]! << 16) | (this.buffer[offset + 2]! << 8) | this.buffer[offset + 3]!) + 64
        headerLength = 4
      }

      const messageHeaderLength = fmt === 0 ? 11 : fmt === 1 ? 7 : fmt === 2 ? 3 : 0
      if (offset + headerLength + messageHeaderLength > this.buffer.length) break
      const headerStart = offset + headerLength

      let fieldValue = 0
      let lengthField = 0
      let typeField = 0
      let streamIdField = 0
      if (fmt === 0) {
        fieldValue = (this.buffer[headerStart]! << 16) | (this.buffer[headerStart + 1]! << 8) | this.buffer[headerStart + 2]!
        lengthField = (this.buffer[headerStart + 3]! << 16) | (this.buffer[headerStart + 4]! << 8) | this.buffer[headerStart + 5]!
        typeField = this.buffer[headerStart + 6]!
        streamIdField = this.buffer.readUInt32LE(headerStart + 7)
      } else if (fmt === 1) {
        fieldValue = (this.buffer[headerStart]! << 16) | (this.buffer[headerStart + 1]! << 8) | this.buffer[headerStart + 2]!
        lengthField = (this.buffer[headerStart + 3]! << 16) | (this.buffer[headerStart + 4]! << 8) | this.buffer[headerStart + 5]!
        typeField = this.buffer[headerStart + 6]!
      } else if (fmt === 2) {
        fieldValue = (this.buffer[headerStart]! << 16) | (this.buffer[headerStart + 1]! << 8) | this.buffer[headerStart + 2]!
      }

      const state = this.streams.get(csid) ?? freshState()
      const needsExtended =
        fmt === 0 || fmt === 1 || fmt === 2 ? fieldValue === 0xffffff : state.hadExtendedTimestamp
      const extendedLength = needsExtended ? 4 : 0
      if (offset + headerLength + messageHeaderLength + extendedLength > this.buffer.length) break
      const payloadStart = headerStart + messageHeaderLength + extendedLength
      const extendedValue = needsExtended ? this.buffer.readUInt32BE(headerStart + messageHeaderLength) : 0

      const wasIncomplete = state.received > 0
      let newTimestamp = state.timestamp
      let newDelta = state.delta
      let newLength = state.length
      let newType = state.type
      let newStreamId = state.streamId
      if (fmt === 0) {
        newTimestamp = needsExtended ? extendedValue : fieldValue
        newDelta = state.length > 0 && !wasIncomplete ? newTimestamp - state.timestamp : 0
        newLength = lengthField
        newType = typeField
        newStreamId = streamIdField
      } else if (fmt === 1) {
        newDelta = needsExtended ? extendedValue : fieldValue
        newTimestamp = state.timestamp + newDelta
        newLength = lengthField
        newType = typeField
      } else if (fmt === 2) {
        newDelta = needsExtended ? extendedValue : fieldValue
        newTimestamp = state.timestamp + newDelta
      } else if (!wasIncomplete) {
        newTimestamp = state.timestamp + state.delta
      }

      state.timestamp = newTimestamp
      state.delta = newDelta
      state.length = newLength
      state.type = newType
      state.streamId = newStreamId
      state.hadExtendedTimestamp = needsExtended
      if (!wasIncomplete) {
        state.data = []
        state.received = 0
      }
      this.streams.set(csid, state)
      void start

      const remaining = state.length - state.received
      if (remaining <= 0) {
        emitIfComplete(csid, state)
        continue
      }
      state.chunkRemaining = Math.min(this.chunkSize, remaining)
      state.incomplete = true
      this.pendingCsId = csid
      offset = payloadStart
      // Loop: the pending branch consumes this chunk's payload.
    }

    this.buffer = offset < this.buffer.length ? Buffer.from(this.buffer.subarray(offset)) : Buffer.alloc(0)
    return messages
  }
}

// ---------- Command helpers ----------

export interface ParsedCommand {
  name: string
  txid: number
  args: Amf0Value[]
}

export function parseCommand(payload: Buffer): ParsedCommand | null {
  if (payload.length === 0) return null
  try {
    const values = decodeAmf0All(payload)
    if (values.length < 2 || typeof values[0] !== 'string' || typeof values[1] !== 'number') return null
    return { name: values[0], txid: values[1], args: values.slice(2) }
  } catch {
    return null
  }
}

export function encodeCommand(name: string, txid: number, args: Amf0Value[] = []): Buffer {
  return Buffer.concat([encodeAmf0(name), encodeAmf0(txid), ...args.map((arg) => encodeAmf0(arg))])
}

export function buildConnectResult(txid: number): Buffer {
  const properties: Amf0Value = {
    fmsVer: 'FMS/3,5,7,7009',
    capabilities: 31,
    mode: 1,
  }
  const information: Amf0Value = {
    level: 'status',
    code: 'NetConnection.Connect.Success',
    description: 'Connection succeeded.',
    objectEncoding: 0,
  }
  return encodeCommand('_result', txid, [properties, information])
}

export function buildResult(txid: number, args: Amf0Value[]): Buffer {
  return encodeCommand('_result', txid, args)
}

export function buildOnStatus(
  code: string,
  description: string,
  level: 'status' | 'error' = 'status',
): Buffer {
  // ffmpeg's onStatus handler skips a null argument before the info
  // object; sending only the object makes its AMF skip run past the
  // end of the packet and it never sets the publish state.
  return encodeCommand('onStatus', 0, [null, { level, code, description }])
}

export function extractPublishKey(streamName: string): string {
  const trimmed = streamName.replace(/^\/+/, '')
  const lastSlash = trimmed.lastIndexOf('/')
  return lastSlash >= 0 ? trimmed.slice(lastSlash + 1) : trimmed
}

// ---------- Connection ----------

export interface PublishInfo {
  key: string
  streamName: string
  streamId: number
  txid: number
}

export interface MediaInfo {
  type: number
  timestamp: number
  payload: Buffer
  streamId: number
  key: string | null
}

export interface RtmpConnectionCallbacks {
  isKeyAllowed?: (key: string) => boolean
  onPublish?: (info: PublishInfo) => boolean
  onMedia?: (info: MediaInfo) => void
  onUnpublish?: (key: string | null, streamId: number) => void
  onClose?: (socket: Socket) => void
  log?: (message: string) => void
}

export class RtmpConnection {
  private handshakeBuffer: Buffer = Buffer.alloc(0)
  private handshakeStage: 'c0c1' | 'c2' | 'done' = 'c0c1'
  private reader = new ChunkReader()
  private nextStreamId = 1
  private streams = new Map<number, { key: string | null }>()
  private publishedKey: string | null = null
  private closed = false
  private readonly nextCsId = 3
  private receivedBytes = 0

  readonly socket: Socket
  private readonly callbacks: RtmpConnectionCallbacks
  constructor(socket: Socket, callbacks: RtmpConnectionCallbacks = {}) {
    this.socket = socket
    this.callbacks = callbacks
    socket.on('data', (chunk: Buffer) => this.onData(chunk))
    socket.on('error', () => this.handleClose())
    socket.on('close', () => this.handleClose())
  }

  private log(message: string): void {
    this.callbacks.log?.(message)
  }

  private handleClose(): void {
    if (this.closed) return
    this.closed = true
    if (this.publishedKey) this.callbacks.onUnpublish?.(this.publishedKey, 0)
    this.callbacks.onClose?.(this.socket)
  }

  close(): void {
    if (!this.socket.destroyed) this.socket.destroy()
  }

  private send(type: number, streamId: number, payload: Buffer, timestamp = 0): void {
    if (this.socket.destroyed) return
    this.socket.write(encodeMessage({ csid: this.nextCsId, type, streamId, timestamp, payload, chunkSize: this.reader.chunkSize }))
  }

  private sendCommand(streamId: number, payload: Buffer): void {
    this.send(MESSAGE_TYPES.command, streamId, payload)
  }

  private onData(chunk: Buffer): void {
    if (this.closed) return
    if (this.handshakeStage === 'done') this.receivedBytes += chunk.length
    if (this.handshakeStage !== 'done') {
      this.handshakeBuffer = this.handshakeBuffer.length ? Buffer.concat([this.handshakeBuffer, chunk]) : Buffer.from(chunk)
      this.runHandshake()
      return
    }
    for (const message of this.reader.push(chunk)) this.handleMessage(message)
  }

  private runHandshake(): void {
    if (this.handshakeStage === 'c0c1') {
      if (this.handshakeBuffer.length < 1 + HANDSHAKE_PACKET_SIZE) return
      const version = this.handshakeBuffer[0]
      if (version !== 3) {
        this.log(`RTMP handshake: unsupported version ${version}`)
        this.close()
        return
      }
      const c1 = Buffer.from(this.handshakeBuffer.subarray(1, 1 + HANDSHAKE_PACKET_SIZE))
      this.handshakeBuffer = Buffer.from(this.handshakeBuffer.subarray(1 + HANDSHAKE_PACKET_SIZE))
      this.socket.write(buildHandshakeResponse(c1))
      this.handshakeStage = 'c2'
    }
    if (this.handshakeStage === 'c2') {
      if (this.handshakeBuffer.length < HANDSHAKE_PACKET_SIZE) return
      // Consume C2 (its contents are an echo of S1 and need no validation).
      this.handshakeBuffer = Buffer.from(this.handshakeBuffer.subarray(HANDSHAKE_PACKET_SIZE))
      this.handshakeStage = 'done'
      if (this.handshakeBuffer.length > 0) {
        const rest = this.handshakeBuffer
        this.handshakeBuffer = Buffer.alloc(0)
        for (const message of this.reader.push(rest)) this.handleMessage(message)
      }
    }
  }

  private sendAck(): void {
    const buf = Buffer.alloc(4)
    buf.writeUInt32BE(this.receivedBytes >>> 0, 0)
    this.send(MESSAGE_TYPES.ack, 0, buf)
  }

  private handleMessage(message: RtmpMessage): void {
    switch (message.type) {
      case MESSAGE_TYPES.chunkSize:
        // ChunkReader already updated its chunk size.
        return
      case MESSAGE_TYPES.setPeerBandwidth:
        // Answer a client's Set Peer Bandwidth with a Window
        // Acknowledgement Size of the same value (RTMP protocol control).
        if (message.payload.length >= 4) {
          const size = message.payload.readUInt32BE(0)
          const buf = Buffer.alloc(4)
          buf.writeUInt32BE(size, 0)
          this.send(MESSAGE_TYPES.windowAckSize, 0, buf)
        }
        return
      case MESSAGE_TYPES.ack:
      case MESSAGE_TYPES.abort:
      case MESSAGE_TYPES.windowAckSize:
        return
      case MESSAGE_TYPES.audio:
      case MESSAGE_TYPES.video:
      case MESSAGE_TYPES.scriptData:
        this.callbacks.onMedia?.({
          type: message.type,
          timestamp: message.timestamp,
          payload: message.payload,
          streamId: message.streamId,
          key: this.publishedKey,
        })
        this.sendAck()
        return
      case MESSAGE_TYPES.aggregate:
        this.handleAggregate(message)
        this.sendAck()
        return
      case MESSAGE_TYPES.command: {
        const command = parseCommand(message.payload)
        if (command) this.handleCommand(message, command)
        return
      }
      default:
        return
    }
  }

  private handleAggregate(message: RtmpMessage): void {
    // Aggregate layout: repeated [1-byte type, 3-byte size, 3-byte delta, payload].
    const subMessages: MediaInfo[] = []
    let offset = 0
    let ok = message.payload.length > 0
    while (ok && offset < message.payload.length) {
      if (offset + 7 > message.payload.length) {
        ok = false
        break
      }
      const type = message.payload[offset]!
      const size = (message.payload[offset + 1]! << 16) | (message.payload[offset + 2]! << 8) | message.payload[offset + 3]!
      const delta = (message.payload[offset + 4]! << 16) | (message.payload[offset + 5]! << 8) | message.payload[offset + 6]!
      offset += 7
      if (offset + size > message.payload.length) {
        ok = false
        break
      }
      const payload = Buffer.from(message.payload.subarray(offset, offset + size))
      offset += size
      subMessages.push({
        type,
        timestamp: message.timestamp + delta,
        payload,
        streamId: message.streamId,
        key: this.publishedKey,
      })
    }
    if (!ok || subMessages.length === 0) {
      // Pass the aggregate through as a single media message.
      this.callbacks.onMedia?.({
        type: message.type,
        timestamp: message.timestamp,
        payload: message.payload,
        streamId: message.streamId,
        key: this.publishedKey,
      })
      return
    }
    for (const sub of subMessages) {
      if (sub.type === MESSAGE_TYPES.audio || sub.type === MESSAGE_TYPES.video || sub.type === MESSAGE_TYPES.scriptData) {
        this.callbacks.onMedia?.(sub)
      }
    }
  }

  private handleCommand(message: RtmpMessage, command: ParsedCommand): void {
    const { name, txid, args } = command
    switch (name) {
      case 'connect': {
        this.sendCommand(0, buildConnectResult(txid))
        const windowAck = Buffer.alloc(4)
        windowAck.writeUInt32BE(2500000, 0)
        this.send(MESSAGE_TYPES.windowAckSize, 0, windowAck)
        const peerBw = Buffer.alloc(5)
        peerBw.writeUInt32BE(2500000, 0)
        peerBw[4] = 2
        this.send(MESSAGE_TYPES.setPeerBandwidth, 0, peerBw)
        return
      }
      case 'releaseStream':
      case 'FCPublish':
        this.sendCommand(message.streamId, buildResult(txid, [null, undefined]))
        return
      case 'createStream': {
        const streamId = this.nextStreamId++
        this.streams.set(streamId, { key: null })
        this.sendCommand(message.streamId, buildResult(txid, [null, streamId]))
        return
      }
      case 'publish': {
        // ffmpeg sends [null, "key", "live"]; other clients send the name
        // first. The stream name is the first string argument.
        const rawName = args.find((arg) => typeof arg === 'string') ?? ''
        const key = extractPublishKey(rawName)
        const allowed = key.length > 0 && (this.callbacks.isKeyAllowed ? this.callbacks.isKeyAllowed(key) : false)
        if (!allowed) {
          this.log(`RTMP publish denied for key "${key}"`)
          this.sendCommand(message.streamId, buildOnStatus('NetStream.Publish.Denied', 'Publish denied: invalid stream key.', 'error'))
          this.close()
          return
        }
        const accepted = this.callbacks.onPublish?.({ key, streamName: rawName, streamId: message.streamId, txid }) ?? false
        if (!accepted) {
          this.log(`RTMP publish rejected for key "${key}" (already publishing)`)
          this.sendCommand(message.streamId, buildOnStatus('NetStream.Publish.BadName', 'Publish failed: stream key already in use.', 'error'))
          this.close()
          return
        }
        this.publishedKey = key
        this.streams.set(message.streamId, { key })
        this.sendCommand(message.streamId, buildResult(txid, [null]))
        const windowAck = Buffer.alloc(4)
        windowAck.writeUInt32BE(2500000, 0)
        this.send(MESSAGE_TYPES.windowAckSize, 0, windowAck)
        const peerBw = Buffer.alloc(5)
        peerBw.writeUInt32BE(2500000, 0)
        peerBw[4] = 2
        this.send(MESSAGE_TYPES.setPeerBandwidth, 0, peerBw)
        this.sendCommand(0, encodeCommand('|RtmpSampleAccess', 0, [true]))
        const begin = Buffer.alloc(4)
        begin.writeUInt32BE(message.streamId, 0)
        this.send(MESSAGE_TYPES.streamBegin, message.streamId, begin)
        this.sendCommand(message.streamId, buildOnStatus('NetStream.Publish.Start', 'Start publishing'))
        this.sendAck()
        return
      }
      case 'deleteStream': {
        const streamId = typeof args[0] === 'number' ? args[0] : message.streamId
        const entry = this.streams.get(streamId)
        if (entry?.key) this.callbacks.onUnpublish?.(entry.key, streamId)
        if (this.publishedKey && entry?.key === this.publishedKey) this.publishedKey = null
        this.streams.delete(streamId)
        if (txid !== 0) this.sendCommand(message.streamId, buildResult(txid, [null, undefined]))
        return
      }
      case 'closeStream': {
        const entry = this.streams.get(message.streamId)
        if (entry?.key) this.callbacks.onUnpublish?.(entry.key, message.streamId)
        if (this.publishedKey && entry?.key === this.publishedKey) this.publishedKey = null
        this.streams.delete(message.streamId)
        if (txid !== 0) this.sendCommand(message.streamId, buildResult(txid, [null, undefined]))
        return
      }
      case 'FCUnpublish': {
        if (this.publishedKey) this.callbacks.onUnpublish?.(this.publishedKey, message.streamId)
        this.publishedKey = null
        if (txid !== 0) this.sendCommand(message.streamId, buildResult(txid, [null, undefined]))
        return
      }
      default:
        if (txid !== 0) this.sendCommand(message.streamId, buildResult(txid, [null, undefined]))
        return
    }
  }
}
