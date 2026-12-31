/**
 * Bonded bidirectional byte transport for the gateway uplink.
 *
 * Faithful TypeScript port of `lib/core/networking/bonded_uplink.dart`.
 *
 * Sender side: `send()` cuts application bytes into sequenced chunks, sends
 * each new chunk on the healthiest registered leg, and emits one XOR parity
 * packet per `fecGroupSize` chunks (preferring a different live leg). A
 * receiver NACK triggers a targeted retransmit from a bounded history, also
 * preferring the other leg.
 *
 * Receiver side: packets are CRC-checked, de-duplicated, held in a bounded
 * reorder buffer and released in sequence order via `onInbound()` / the
 * `inbound` async iterable. One missing chunk in a parity group is rebuilt
 * locally; two or more missing chunks produce NACKs. A new stream epoch
 * resets reassembly.
 *
 * The class is single-threaded in the JS sense and expects `send()` calls to
 * be awaited in order. Inbound packets may arrive on any leg, in any order,
 * at any time.
 */

import { BondPacket, BOND_PARITY_MEMBER_SIZE, bondCrc32 } from './bonded-protocol.ts'

export type BondedLegHealth = 'online' | 'degraded' | 'down'

export const BOND_HEALTH_ORDER: Record<BondedLegHealth, number> = {
  online: 0,
  degraded: 1,
  down: 2,
}

export type BondedLegBytesHandler = (bytes: Uint8Array) => void

/**
 * The only network surface a bonded uplink needs from one path.
 *
 * A production adapter owns one socket per physical leg and forwards raw
 * bonded packets in both directions. Tests implement this with an in-memory
 * lossy/reordering pair, which keeps `BondedUplink` independent of `dgram`
 * and of RTMP.
 *
 * `send()` reports whether the bytes were handed to the path; the bonded
 * layer turns a false/throw into a failed-send count and fails over to the
 * next healthy leg. There is deliberately no retry inside the transport:
 * retry, FEC and duplicate suppression belong to the bonded layer.
 */
export interface BondedLegTransport {
  readonly id: string
  readonly isOpen: boolean
  /** Hands one complete bonded packet to the path. */
  send(bytes: Uint8Array): Promise<boolean>
  close(): Promise<void>
  /** Subscribe to inbound datagrams. Returns an unsubscribe function. */
  subscribe(handler: BondedLegBytesHandler): () => void
}

export interface BondedUplinkConfigOptions {
  chunkSize?: number
  fecGroupSize?: number
  reorderBufferSize?: number
  retransmitWindow?: number
  nackGapThreshold?: number
  maxConsecutiveFailures?: number
  maxRetransmitsPerSequence?: number
  sendTimeoutMs?: number
}

export class BondedUplinkConfig {
  readonly chunkSize: number
  readonly fecGroupSize: number
  readonly reorderBufferSize: number
  readonly retransmitWindow: number
  readonly nackGapThreshold: number
  readonly maxConsecutiveFailures: number
  readonly maxRetransmitsPerSequence: number
  readonly sendTimeoutMs: number

  constructor(options: BondedUplinkConfigOptions = {}) {
    this.chunkSize = options.chunkSize ?? 1000
    this.fecGroupSize = options.fecGroupSize ?? 8
    this.reorderBufferSize = options.reorderBufferSize ?? 256
    this.retransmitWindow = options.retransmitWindow ?? 512
    this.nackGapThreshold = options.nackGapThreshold ?? 8
    this.maxConsecutiveFailures = options.maxConsecutiveFailures ?? 3
    this.maxRetransmitsPerSequence = options.maxRetransmitsPerSequence ?? 3
    this.sendTimeoutMs = options.sendTimeoutMs ?? 1500

    if (this.chunkSize <= 0) throw new RangeError('chunkSize must be positive')
    if (this.fecGroupSize < 0) throw new RangeError('fecGroupSize 0 disables parity')
    if (this.reorderBufferSize <= 0) throw new RangeError('the reorder buffer must be bounded')
    if (this.retransmitWindow <= 0) throw new RangeError('the retransmit history must be bounded')
    if (this.nackGapThreshold < 0) throw new RangeError('a negative gap threshold is meaningless')
    if (this.maxConsecutiveFailures <= 0) throw new RangeError('a leg must fail before going down')
    if (this.maxRetransmitsPerSequence <= 0) throw new RangeError('retransmits must be bounded')
    if (this.sendTimeoutMs <= 0) throw new RangeError('sendTimeoutMs must be positive')
  }
}

export interface BondedLegStats {
  id: string
  weight: number
  health: BondedLegHealth
  /** Packets handed to this leg (data, parity and control). */
  sent: number
  /** Packets received from this leg. */
  received: number
  /** Data chunks acknowledged by the peer. */
  acked: number
  /** Data chunks this leg was originally chosen for that the peer NACKed. */
  lost: number
  /** NACKed chunks that later arrived and were acknowledged. */
  recovered: number
  paritySent: number
  retransmitsSent: number
  bytesSent: number
  failedSends: number
  consecutiveFailures: number
  isDown: boolean
}

export interface BondedUplinkStats {
  epoch: number
  nextSequence: number
  chunksSent: number
  paritySent: number
  retransmitsSent: number
  bytesSent: number
  acksSent: number
  acksReceived: number
  nacksSent: number
  nacksReceived: number
  deliveredChunks: number
  deliveredBytes: number
  duplicates: number
  corrupt: number
  dropped: number
  buffered: number
  maxBuffered: number
  fecRecovered: number
  retransmitRecovered: number
  staleEpochs: number
  legs: BondedLegStats[]
}

interface Leg {
  id: string
  transport: BondedLegTransport
  weight: number
  health: BondedLegHealth
  consecutiveFailures: number
  sent: number
  received: number
  acked: number
  lost: number
  recovered: number
  paritySent: number
  retransmitsSent: number
  bytesSent: number
  failedSends: number
}

interface FecMember {
  seq: number
  payload: Uint8Array
  timestampUs: number
}

interface ParityMember {
  seq: number
  length: number
  timestampUs: number
  crc: number
}

export interface RegisterLegOptions {
  weight?: number
  health?: BondedLegHealth
}

export interface BondedUplinkOptions {
  config?: BondedUplinkConfig | BondedUplinkConfigOptions
  /**
   * Injectable clock returning microseconds since the Unix epoch, for
   * deterministic timestamps in tests. Defaults to `Date.now() * 1000`.
   */
  clock?: () => number
}

/**
 * Async-iterable view of delivered chunks. Unlike `onInbound()` handlers
 * (called synchronously on delivery), this buffers until an iterator pulls.
 * Use one or the other, not both, for a given consumer.
 */
class InboundIterable implements AsyncIterable<Uint8Array> {
  private queue: Uint8Array[] = []
  private waiters: Array<(result: IteratorResult<Uint8Array>) => void> = []
  private done = false

  push(bytes: Uint8Array): void {
    if (this.done) return
    const waiter = this.waiters.shift()
    if (waiter) {
      waiter({ done: false, value: bytes })
    } else {
      this.queue.push(bytes)
    }
  }

  close(): void {
    this.done = true
    while (this.waiters.length > 0) {
      this.waiters.shift()?.({ done: true, value: undefined })
    }
  }

  [Symbol.asyncIterator](): AsyncIterator<Uint8Array> {
    const self = this
    return {
      next(): Promise<IteratorResult<Uint8Array>> {
        if (self.done && self.queue.length === 0) {
          return Promise.resolve({ done: true, value: undefined })
        }
        const queued = self.queue.shift()
        if (queued !== undefined) {
          return Promise.resolve({ done: false, value: queued })
        }
        return new Promise((resolve) => self.waiters.push(resolve))
      },
      return(): Promise<IteratorResult<Uint8Array>> {
        self.close()
        return Promise.resolve({ done: true, value: undefined })
      },
    }
  }
}

export class BondedUplink {
  readonly config: BondedUplinkConfig
  private clock: () => number

  private legs = new Map<string, Leg>()
  private unsubscribes = new Map<string, () => void>()
  private inboundHandlers = new Set<(bytes: Uint8Array) => void>()
  private inboundIterable = new InboundIterable()
  /** Sorted-by-key view is computed on demand; size is bounded (<=256). */
  private reorder = new Map<number, Uint8Array>()
  private recentPayloads = new Map<number, Uint8Array>()
  private sendHistory = new Map<number, Uint8Array>()
  private sentLegBySeq = new Map<number, string>()
  private retransmitCounts = new Map<number, number>()
  private nackedSeqs = new Set<number>()
  private pendingFec = new Map<number, FecMember[]>()
  private nackRequested = new Set<number>()

  private closed = false
  private _epoch = 0
  private _nextSeq = 0
  private lastDataLeg: string | null = null
  private receiveEpoch = -1
  private nextExpected = 0

  private chunksSent = 0
  private paritySent = 0
  private retransmitsSent = 0
  private bytesSent = 0
  private acksSent = 0
  private acksReceived = 0
  private nacksSent = 0
  private nacksReceived = 0
  private deliveredChunks = 0
  private deliveredBytes = 0
  private duplicates = 0
  private corrupt = 0
  private dropped = 0
  private maxBuffered = 0
  private fecRecovered = 0
  private retransmitRecovered = 0
  private staleEpochs = 0

  constructor(options: BondedUplinkOptions = {}) {
    this.config = options.config instanceof BondedUplinkConfig
      ? options.config
      : new BondedUplinkConfig(options.config)
    this.clock = options.clock ?? (() => Date.now() * 1000)
  }

  /** Reassembled application chunks, in stream order (async iterable). */
  get inbound(): AsyncIterable<Uint8Array> {
    return this.inboundIterable
  }

  /**
   * Subscribe to reassembled application chunks, in stream order.
   * Returns an unsubscribe function.
   */
  onInbound(handler: (bytes: Uint8Array) => void): () => void {
    this.inboundHandlers.add(handler)
    return () => {
      this.inboundHandlers.delete(handler)
    }
  }

  get epoch(): number {
    return this._epoch
  }

  /** Sequence the next `send()` chunk will use. */
  get nextSequence(): number {
    return this._nextSeq
  }

  get isClosed(): boolean {
    return this.closed
  }

  get legStats(): BondedLegStats[] {
    return [...this.legs.values()].map((leg) => ({
      id: leg.id,
      weight: leg.weight,
      health: leg.health,
      sent: leg.sent,
      received: leg.received,
      acked: leg.acked,
      lost: leg.lost,
      recovered: leg.recovered,
      paritySent: leg.paritySent,
      retransmitsSent: leg.retransmitsSent,
      bytesSent: leg.bytesSent,
      failedSends: leg.failedSends,
      consecutiveFailures: leg.consecutiveFailures,
      isDown: leg.health === 'down',
    }))
  }

  get stats(): BondedUplinkStats {
    return {
      epoch: this._epoch,
      nextSequence: this._nextSeq,
      chunksSent: this.chunksSent,
      paritySent: this.paritySent,
      retransmitsSent: this.retransmitsSent,
      bytesSent: this.bytesSent,
      acksSent: this.acksSent,
      acksReceived: this.acksReceived,
      nacksSent: this.nacksSent,
      nacksReceived: this.nacksReceived,
      deliveredChunks: this.deliveredChunks,
      deliveredBytes: this.deliveredBytes,
      duplicates: this.duplicates,
      corrupt: this.corrupt,
      dropped: this.dropped,
      buffered: this.reorder.size,
      maxBuffered: this.maxBuffered,
      fecRecovered: this.fecRecovered,
      retransmitRecovered: this.retransmitRecovered,
      staleEpochs: this.staleEpochs,
      legs: this.legStats,
    }
  }

  /**
   * Registers one physical path. `weight` breaks ties between equally healthy
   * legs (higher wins); `health` is the initial explicit state.
   */
  registerLeg(id: string, transport: BondedLegTransport, options: RegisterLegOptions = {}): void {
    this.ensureOpen()
    if (!id) throw new Error('A bonded leg needs a non-empty id')
    if (this.legs.has(id)) throw new Error(`Bonded leg "${id}" is already registered`)
    const leg: Leg = {
      id,
      transport,
      weight: options.weight ?? 1,
      health: options.health ?? 'online',
      consecutiveFailures: 0,
      sent: 0,
      received: 0,
      acked: 0,
      lost: 0,
      recovered: 0,
      paritySent: 0,
      retransmitsSent: 0,
      bytesSent: 0,
      failedSends: 0,
    }
    this.legs.set(id, leg)
    this.unsubscribes.set(id, subscribeToTransport(transport, (bytes) => {
      this.handleInbound(id, bytes)
    }, () => this.markFailure(leg)))
  }

  async removeLeg(id: string, options: { closeTransport?: boolean } = {}): Promise<void> {
    const unsubscribe = this.unsubscribes.get(id)
    this.unsubscribes.delete(id)
    unsubscribe?.()
    const leg = this.legs.get(id)
    this.legs.delete(id)
    if (leg && options.closeTransport !== false) {
      try {
        await leg.transport.close()
      } catch {
        // A leg that is already gone is still removed.
      }
    }
  }

  /** External health update, for example from a latency/loss probe. */
  setLegHealth(id: string, health: BondedLegHealth): void {
    const leg = this.legs.get(id)
    if (!leg) throw new Error(`Unknown bonded leg: ${id}`)
    leg.health = health
    if (health !== 'down') leg.consecutiveFailures = 0
  }

  setLegWeight(id: string, weight: number): void {
    const leg = this.legs.get(id)
    if (!leg) throw new Error(`Unknown bonded leg: ${id}`)
    leg.weight = weight
  }

  /**
   * Starts a new outbound stream epoch. Sequence numbers restart at zero and
   * the retransmit/FEC history is cleared. The receiver discards an in-flight
   * old epoch when the first new packet arrives.
   */
  beginEpoch(epoch?: number): void {
    this._epoch = (epoch ?? ((this._epoch + 1) & 0xFFFFFFFF)) >>> 0
    this._nextSeq = 0
    this.sendHistory.clear()
    this.sentLegBySeq.clear()
    this.retransmitCounts.clear()
    this.nackedSeqs.clear()
    this.pendingFec.clear()
    this.lastDataLeg = null
  }

  /** Sends application bytes as ordered bonded chunks. */
  async send(bytes: Uint8Array): Promise<void> {
    this.ensureOpen()
    if (bytes.length === 0) return
    let offset = 0
    while (offset < bytes.length) {
      const end = offset + this.config.chunkSize
      const limit = end < bytes.length ? end : bytes.length
      const payload = Uint8Array.from(bytes.subarray(offset, limit))
      const seq = this._nextSeq
      this._nextSeq++
      const packet = new BondPacket({
        kind: 'data',
        epoch: this._epoch,
        seq,
        timestampUs: this.clock(),
        payload,
      })
      this.rememberPacket(seq, packet.encode())
      const leg = await this.sendPacket(packet)
      if (!leg) {
        throw new Error('No live bonded leg can carry the stream.')
      }
      this.sentLegBySeq.set(seq, leg.id)
      this.lastDataLeg = leg.id
      await this.maybeSendParity(seq, packet)
      offset = limit
    }
  }

  /** Emits parity for the current partial FEC group. */
  async flushFec(): Promise<void> {
    this.ensureOpen()
    const groups = [...this.pendingFec.values()]
    this.pendingFec.clear()
    for (const members of groups) {
      await this.sendParity(members)
    }
  }

  /**
   * Asks for the next missing sequence on the receiver side. `upToSequence`
   * lets the caller stop sweeping once it knows the sender finished (pass
   * `sender.nextSequence`); omit it to sweep unconditionally.
   */
  requestRetransmits(options: { upToSequence?: number } = {}): void {
    this.ensureOpen()
    if (options.upToSequence !== undefined && this.nextExpected >= options.upToSequence) return
    this.requestRetransmit(this.nextExpected)
  }

  /**
   * Feeds one raw packet from `legId` into the receiver or control plane.
   * Public so tests can inject packets from a simulated lossy/reordering
   * network without a socket.
   */
  handleInbound(legId: string, bytes: Uint8Array): void {
    if (this.closed) return
    const leg = this.legs.get(legId)
    if (!leg) return
    leg.received++
    const packet = BondPacket.tryDecode(bytes)
    if (!packet) {
      this.corrupt++
      return
    }
    switch (packet.kind) {
      case 'ack':
        this.handleAck(packet)
        break
      case 'nack':
        this.handleNack(packet)
        break
      case 'data':
        this.handleData(packet)
        break
      case 'parity':
        this.handleParity(packet)
        break
    }
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    for (const unsubscribe of this.unsubscribes.values()) {
      try {
        unsubscribe()
      } catch {
        // Best effort.
      }
    }
    this.unsubscribes.clear()
    for (const leg of this.legs.values()) {
      try {
        await leg.transport.close()
      } catch {
        // Closing is best effort; every leg is still forgotten.
      }
    }
    this.legs.clear()
    this.inboundHandlers.clear()
    this.inboundIterable.close()
  }

  private async sendPacket(packet: BondPacket, options: { avoid?: string } = {}): Promise<Leg | null> {
    const legs = this.orderedLegs(options.avoid)
    if (legs.length === 0) return null
    const bytes = packet.encode()
    for (const leg of legs) {
      if (!leg.transport.isOpen) {
        this.markFailure(leg)
        continue
      }
      let ok = false
      try {
        ok = await sendWithTimeout(leg.transport, bytes, this.config.sendTimeoutMs)
      } catch {
        ok = false
      }
      if (!ok) {
        this.markFailure(leg)
        continue
      }
      leg.consecutiveFailures = 0
      leg.sent++
      leg.bytesSent += bytes.length
      this.countSent(packet, leg)
      return leg
    }
    return null
  }

  private orderedLegs(avoid?: string): Leg[] {
    const live = [...this.legs.values()].filter((leg) => leg.health !== 'down')
    live.sort((a, b) => {
      const aAvoided = a.id === avoid ? 1 : 0
      const bAvoided = b.id === avoid ? 1 : 0
      if (aAvoided !== bAvoided) return aAvoided - bAvoided
      if (a.health !== b.health) return BOND_HEALTH_ORDER[a.health] - BOND_HEALTH_ORDER[b.health]
      if (a.weight !== b.weight) return b.weight - a.weight
      if (a.consecutiveFailures !== b.consecutiveFailures) {
        return a.consecutiveFailures - b.consecutiveFailures
      }
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
    })
    return live
  }

  private markFailure(leg: Leg): void {
    leg.failedSends++
    leg.consecutiveFailures++
    if (leg.consecutiveFailures >= this.config.maxConsecutiveFailures) {
      leg.health = 'down'
    }
  }

  private countSent(packet: BondPacket, leg: Leg): void {
    switch (packet.kind) {
      case 'data':
        if (packet.retransmit) {
          this.retransmitsSent++
          leg.retransmitsSent++
        } else {
          this.chunksSent++
          this.bytesSent += packet.payload.length
        }
        break
      case 'parity':
        this.paritySent++
        leg.paritySent++
        break
      case 'ack':
        this.acksSent++
        break
      case 'nack':
        this.nacksSent++
        break
    }
  }

  private async maybeSendParity(seq: number, data: BondPacket): Promise<void> {
    if (this.config.fecGroupSize < 2) return
    const groupStart = seq - (seq % this.config.fecGroupSize)
    let members = this.pendingFec.get(groupStart)
    if (!members) {
      members = []
      this.pendingFec.set(groupStart, members)
    }
    members.push({ seq, payload: data.payload, timestampUs: data.timestampUs })
    if (members.length < this.config.fecGroupSize) return
    this.pendingFec.delete(groupStart)
    await this.sendParity(members)
  }

  private async sendParity(members: FecMember[]): Promise<void> {
    if (members.length === 0) return
    let longest = 0
    for (const member of members) {
      longest = Math.max(longest, member.payload.length)
    }
    const parity = new Uint8Array(members.length * BOND_PARITY_MEMBER_SIZE + longest)
    const view = new DataView(parity.buffer, parity.byteOffset, parity.byteLength)
    const xor = new Uint8Array(longest)
    let offset = 0
    for (const member of members) {
      view.setUint32(offset, member.seq >>> 0, true)
      view.setUint16(offset + 4, member.payload.length, true)
      view.setBigUint64(offset + 6, BigInt.asUintN(64, BigInt(Math.trunc(member.timestampUs))), true)
      view.setUint32(offset + 14, bondCrc32(member.payload) >>> 0, true)
      offset += BOND_PARITY_MEMBER_SIZE
      for (let i = 0; i < member.payload.length; i++) {
        xor[i] ^= member.payload[i]
      }
    }
    parity.set(xor, offset)
    const packet = new BondPacket({
      kind: 'parity',
      epoch: this._epoch,
      seq: members[0].seq,
      timestampUs: this.clock(),
      payload: parity,
      groupSize: members.length,
    })
    await this.sendPacket(packet, { avoid: this.lastDataLeg ?? undefined })
  }

  private rememberPacket(seq: number, encoded: Uint8Array): void {
    this.sendHistory.set(seq, encoded)
    while (this.sendHistory.size > this.config.retransmitWindow) {
      const oldest = this.sendHistory.keys().next().value as number
      this.sendHistory.delete(oldest)
      this.sentLegBySeq.delete(oldest)
      this.retransmitCounts.delete(oldest)
      this.nackedSeqs.delete(oldest)
    }
  }

  private handleAck(packet: BondPacket): void {
    if (packet.epoch !== this._epoch) return
    const legId = this.sentLegBySeq.get(packet.seq)
    if (legId === undefined) return
    this.sentLegBySeq.delete(packet.seq)
    this.acksReceived++
    const leg = this.legs.get(legId)
    if (leg) leg.acked++
    if (this.nackedSeqs.delete(packet.seq)) {
      if (leg) leg.recovered++
      this.retransmitRecovered++
    }
    this.retransmitCounts.delete(packet.seq)
    this.sendHistory.delete(packet.seq)
  }

  private handleNack(packet: BondPacket): void {
    if (packet.epoch !== this._epoch) return
    this.nacksReceived++
    const encoded = this.sendHistory.get(packet.seq)
    if (!encoded) return
    const attempts = this.retransmitCounts.get(packet.seq) ?? 0
    if (attempts >= this.config.maxRetransmitsPerSequence) return
    const original = BondPacket.tryDecode(encoded)
    if (!original) return
    this.retransmitCounts.set(packet.seq, attempts + 1)
    const originalLeg = this.sentLegBySeq.get(packet.seq)
    if (attempts === 0 && originalLeg !== undefined) {
      const leg = this.legs.get(originalLeg)
      if (leg) leg.lost++
    }
    this.nackedSeqs.add(packet.seq)
    const retransmit = new BondPacket({
      kind: original.kind,
      epoch: original.epoch,
      seq: original.seq,
      timestampUs: original.timestampUs,
      payload: original.payload,
      groupSize: original.groupSize,
      retransmit: true,
    })
    void this.sendPacket(retransmit, { avoid: originalLeg }).catch(() => {})
  }

  private handleData(packet: BondPacket): void {
    if (!this.acceptEpoch(packet.epoch)) return
    const seq = packet.seq
    if (seq < this.nextExpected || this.reorder.has(seq)) {
      this.duplicates++
      return
    }
    const tooFar = seq >= this.nextExpected + this.config.reorderBufferSize
    const bufferFull = seq > this.nextExpected && this.reorder.size >= this.config.reorderBufferSize
    if (tooFar || bufferFull) {
      this.dropped++
      this.requestRetransmit(this.nextExpected)
      return
    }
    this.buffer(seq, Uint8Array.from(packet.payload))
    this.sendAck(seq)
    this.deliverContiguous()
    this.maybeNackGap()
  }

  private handleParity(packet: BondPacket): void {
    if (!this.acceptEpoch(packet.epoch)) return
    const count = packet.groupSize
    if (count <= 0) {
      this.corrupt++
      return
    }
    const metaLength = count * BOND_PARITY_MEMBER_SIZE
    if (packet.payload.length < metaLength) {
      this.corrupt++
      return
    }
    const view = new DataView(
      packet.payload.buffer,
      packet.payload.byteOffset,
      packet.payload.byteLength,
    )
    const xorLength = packet.payload.length - metaLength
    const members: ParityMember[] = []
    let expectedLongest = 0
    for (let i = 0; i < count; i++) {
      const offset = i * BOND_PARITY_MEMBER_SIZE
      const length = view.getUint16(offset + 4, true)
      expectedLongest = Math.max(expectedLongest, length)
      members.push({
        seq: view.getUint32(offset, true),
        length,
        timestampUs: Number(view.getBigUint64(offset + 6, true)),
        crc: view.getUint32(offset + 14, true),
      })
    }
    if (xorLength < expectedLongest) {
      this.corrupt++
      return
    }
    const missing: ParityMember[] = []
    for (const member of members) {
      if (this.payloadFor(member.seq) === undefined) missing.push(member)
    }
    if (missing.length === 0) return
    if (missing.length > 1) {
      for (const member of missing) {
        this.requestRetransmit(member.seq)
      }
      return
    }
    const target = missing[0]
    if (target.length > xorLength) {
      this.requestRetransmit(target.seq)
      return
    }
    const recovered = Uint8Array.from(packet.payload.subarray(metaLength))
    for (const member of members) {
      if (member.seq === target.seq) continue
      const known = this.payloadFor(member.seq)
      if (known === undefined) {
        // The group is not fully known after all (reorder history rotated);
        // fall back to the bounded retransmit path.
        this.requestRetransmit(target.seq)
        return
      }
      for (let i = 0; i < known.length; i++) {
        recovered[i] ^= known[i]
      }
    }
    const payload = recovered.subarray(0, target.length)
    if (bondCrc32(payload) !== target.crc) {
      this.requestRetransmit(target.seq)
      return
    }
    this.fecRecovered++
    this.acceptRecovered(target.seq, Uint8Array.from(payload))
  }

  private payloadFor(seq: number): Uint8Array | undefined {
    return this.reorder.get(seq) ?? this.recentPayloads.get(seq)
  }

  private acceptRecovered(seq: number, payload: Uint8Array): void {
    if (seq < this.nextExpected || this.reorder.has(seq)) return
    const tooFar = seq >= this.nextExpected + this.config.reorderBufferSize
    const bufferFull = seq > this.nextExpected && this.reorder.size >= this.config.reorderBufferSize
    if (tooFar || bufferFull) {
      this.dropped++
      this.requestRetransmit(this.nextExpected)
      return
    }
    this.buffer(seq, payload)
    this.sendAck(seq)
    this.deliverContiguous()
  }

  private maybeNackGap(): void {
    if (this.config.nackGapThreshold <= 0 || this.reorder.size === 0) return
    const first = this.firstReorderKey()
    if (first !== undefined && first - this.nextExpected >= this.config.nackGapThreshold) {
      this.requestRetransmit(this.nextExpected)
    }
  }

  private firstReorderKey(): number | undefined {
    let min: number | undefined
    for (const key of this.reorder.keys()) {
      if (min === undefined || key < min) min = key
    }
    return min
  }

  private buffer(seq: number, payload: Uint8Array): void {
    this.reorder.set(seq, payload)
    this.recentPayloads.delete(seq)
    this.recentPayloads.set(seq, payload)
    while (this.recentPayloads.size > this.config.reorderBufferSize) {
      const oldest = this.recentPayloads.keys().next().value as number
      this.recentPayloads.delete(oldest)
    }
    this.nackRequested.delete(seq)
    if (this.reorder.size > this.maxBuffered) this.maxBuffered = this.reorder.size
  }

  private deliverContiguous(): void {
    while (this.reorder.size > 0) {
      const first = this.firstReorderKey()
      if (first === undefined || first !== this.nextExpected) break
      const payload = this.reorder.get(first) as Uint8Array
      this.reorder.delete(first)
      this.nextExpected++
      this.deliveredChunks++
      this.deliveredBytes += payload.length
      if (!this.closed) {
        for (const handler of [...this.inboundHandlers]) {
          handler(payload)
        }
        this.inboundIterable.push(payload)
      }
    }
  }

  private sendAck(seq: number): void {
    const packet = new BondPacket({
      kind: 'ack',
      epoch: this.receiveEpoch,
      seq,
      timestampUs: this.clock(),
      payload: new Uint8Array(0),
    })
    void this.sendPacket(packet).catch(() => {})
  }

  private requestRetransmit(seq: number): void {
    if (seq < 0 || this.receiveEpoch < 0 || this.nackRequested.has(seq)) return
    this.nackRequested.add(seq)
    const packet = new BondPacket({
      kind: 'nack',
      epoch: this.receiveEpoch,
      seq,
      timestampUs: this.clock(),
      payload: new Uint8Array(0),
    })
    void this.sendPacket(packet).catch(() => {})
  }

  private acceptEpoch(epoch: number): boolean {
    if (this.receiveEpoch < 0) {
      this.receiveEpoch = epoch
      return true
    }
    if (epoch === this.receiveEpoch) return true
    if (isNewerEpoch(epoch, this.receiveEpoch)) {
      this.resetReceiver(epoch)
      return true
    }
    this.staleEpochs++
    return false
  }

  private resetReceiver(epoch: number): void {
    this.receiveEpoch = epoch
    this.nextExpected = 0
    this.reorder.clear()
    this.recentPayloads.clear()
    this.nackRequested.clear()
  }

  private ensureOpen(): void {
    if (this.closed) throw new Error('The bonded uplink is closed.')
  }
}

function isNewerEpoch(candidate: number, current: number): boolean {
  const distance = (candidate - current) >>> 0
  return distance !== 0 && distance < 0x80000000
}

async function sendWithTimeout(
  transport: BondedLegTransport,
  bytes: Uint8Array,
  timeoutMs: number,
): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      transport.send(bytes),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs)
      }),
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/**
 * Subscribe to a transport, supporting the canonical `subscribe()` API, an
 * `onBytes(handler)` method, an EventEmitter-style `on('bytes')`, and an
 * `onBytes` async iterable.
 */
function subscribeToTransport(
  transport: BondedLegTransport,
  handler: BondedLegBytesHandler,
  onError: () => void,
): () => void {
  const candidate = transport as unknown as Record<string, unknown>
  if (typeof candidate.subscribe === 'function') {
    return (candidate.subscribe as (h: BondedLegBytesHandler) => () => void)(handler)
  }
  if (typeof candidate.onBytes === 'function') {
    const result = (candidate.onBytes as (h: BondedLegBytesHandler) => unknown)(handler)
    return typeof result === 'function' ? (result as () => void) : () => {}
  }
  if (typeof candidate.on === 'function') {
    const emitter = transport as unknown as {
      on(event: string, fn: (...args: never[]) => void): unknown
      off?: (event: string, fn: (...args: never[]) => void) => void
      removeListener?: (event: string, fn: (...args: never[]) => void) => void
    }
    const bytesHandler = (bytes: Uint8Array) => handler(bytes)
    emitter.on('bytes', bytesHandler as never)
    if (typeof emitter.on === 'function') {
      const errorHandler = () => onError()
      emitter.on('error', errorHandler as never)
      return () => {
        const remove = emitter.off ?? emitter.removeListener
        remove?.('bytes', bytesHandler as never)
        remove?.('error', errorHandler as never)
      }
    }
    return () => {}
  }
  if (
    candidate.onBytes !== undefined &&
    typeof (candidate.onBytes as AsyncIterable<Uint8Array>)[Symbol.asyncIterator] === 'function'
  ) {
    let stopped = false
    void (async () => {
      try {
        for await (const bytes of candidate.onBytes as AsyncIterable<Uint8Array>) {
          if (stopped) break
          handler(bytes)
        }
      } catch {
        if (!stopped) onError()
      }
    })()
    return () => {
      stopped = true
    }
  }
  throw new TypeError(
    `Bonded leg transport "${transport.id}" has no subscribe/onBytes/on API`,
  )
}
