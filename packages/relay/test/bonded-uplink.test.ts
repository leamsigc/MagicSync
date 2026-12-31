import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { BondPacket } from '../src/bonded-protocol.ts'
import {
  BondedUplink,
  BondedUplinkConfig,
  type BondedLegStats,
  type BondedLegTransport,
} from '../src/bonded-uplink.ts'

function bytes(length: number, seed = 7): Uint8Array {
  // Deterministic LCG — same shape as the Dart tests' seeded Random.
  let state = seed * 2654435761 + 1
  const out = new Uint8Array(length)
  for (let i = 0; i < length; i++) {
    state = (state * 1103515245 + 12345) & 0x7FFFFFFF
    out[i] = state % 256
  }
  return out
}

async function pump(rounds = 25): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

async function waitUntil(
  condition: () => boolean,
  what: string,
  timeoutMs = 5000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

/** One in-memory path endpoint. */
class FakeLeg implements BondedLegTransport {
  readonly id: string
  private handlers = new Set<(bytes: Uint8Array) => void>()
  sent: Uint8Array[] = []
  held: Uint8Array[] = []
  /** Packets dropped on first delivery, keyed `kind:seq`. */
  dropOnce = new Set<string>()
  peer: FakeLeg | null = null
  isOpen = true
  failSends = false
  holdSends = false

  constructor(id: string) {
    this.id = id
  }

  subscribe(handler: (bytes: Uint8Array) => void): () => void {
    this.handlers.add(handler)
    return () => {
      this.handlers.delete(handler)
    }
  }

  async send(data: Uint8Array): Promise<boolean> {
    const copy = Uint8Array.from(data)
    this.sent.push(copy)
    if (!this.isOpen || this.failSends) return false
    const packet = BondPacket.tryDecode(copy)
    if (packet && this.dropOnce.delete(`${packet.kind}:${packet.seq}`)) {
      return true
    }
    if (this.holdSends) {
      this.held.push(copy)
      return true
    }
    this.peer?.inject(copy)
    return true
  }

  deliverHeld(reversed = false): void {
    const packets = [...this.held]
    this.held = []
    if (reversed) packets.reverse()
    for (const packet of packets) this.peer?.inject(packet)
  }

  inject(data: Uint8Array): void {
    // Deliver asynchronously, like a broadcast stream / real socket: a
    // synchronous delivery would let an ACK arrive before `send()` has
    // recorded which leg carried the chunk.
    const copy = Uint8Array.from(data)
    setTimeout(() => {
      for (const handler of [...this.handlers]) handler(Uint8Array.from(copy))
    }, 0)
  }

  async close(): Promise<void> {
    this.isOpen = false
    this.handlers.clear()
  }
}

class Pair {
  a: BondedUplink
  b: BondedUplink
  aLegs = new Map<string, FakeLeg>()
  bLegs = new Map<string, FakeLeg>()
  received: number[] = []
  private unsubscribeInbound: () => void

  constructor(config: BondedUplinkConfig, ids: string[]) {
    this.a = new BondedUplink({ config })
    this.b = new BondedUplink({ config })
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i]
      const aLeg = new FakeLeg(id)
      const bLeg = new FakeLeg(id)
      aLeg.peer = bLeg
      bLeg.peer = aLeg
      this.aLegs.set(id, aLeg)
      this.bLegs.set(id, bLeg)
      const weight = ids.length - i
      this.a.registerLeg(id, aLeg, { weight })
      this.b.registerLeg(id, bLeg, { weight })
    }
    this.unsubscribeInbound = this.b.onInbound((chunk) => {
      this.received.push(...chunk)
    })
  }

  async dispose(): Promise<void> {
    this.unsubscribeInbound()
    await this.a.close()
    await this.b.close()
  }
}

describe('BondedUplink', () => {
  it('in-order round trip preserves every byte', async () => {
    const pair = new Pair(new BondedUplinkConfig(), ['wifi'])
    try {
      const data = bytes(5000)
      await pair.a.send(data)
      await pump()
      assert.deepEqual(pair.received, [...data])
      assert.equal(pair.b.stats.deliveredChunks, 5)
      assert.equal(pair.a.stats.nextSequence, 5)
    } finally {
      await pair.dispose()
    }
  })

  it('reordered delivery is reassembled in sequence order', async () => {
    const pair = new Pair(new BondedUplinkConfig(), ['wifi'])
    try {
      const data = bytes(8000)
      const leg = pair.aLegs.get('wifi') as FakeLeg
      leg.holdSends = true
      await pair.a.send(data)
      leg.holdSends = false
      leg.deliverHeld(true)
      await pump(10)
      assert.deepEqual(pair.received, [...data])
      assert.equal(pair.b.stats.buffered, 0)
    } finally {
      await pair.dispose()
    }
  })

  it('one lost chunk in a group is rebuilt by XOR parity', async () => {
    const pair = new Pair(new BondedUplinkConfig(), ['wifi'])
    try {
      const data = bytes(8000)
      ;(pair.aLegs.get('wifi') as FakeLeg).dropOnce.add('data:3')
      await pair.a.send(data)
      await pump()
      assert.deepEqual(pair.received, [...data])
      assert.equal(pair.b.stats.fecRecovered, 1)
      assert.equal(pair.a.stats.retransmitsSent, 0)
    } finally {
      await pair.dispose()
    }
  })

  it('two losses in a group trigger targeted retransmit', async () => {
    const pair = new Pair(new BondedUplinkConfig(), ['wifi'])
    try {
      const data = bytes(8000)
      const leg = pair.aLegs.get('wifi') as FakeLeg
      leg.dropOnce.add('data:2')
      leg.dropOnce.add('data:5')
      await pair.a.send(data)
      await pump()
      assert.deepEqual(pair.received, [...data])
      assert.equal(pair.b.stats.fecRecovered, 0)
      assert.equal(pair.a.stats.retransmitsSent, 2)
      assert.equal(pair.a.stats.retransmitRecovered, 2)
      const legStats = pair.a.legStats[0]
      assert.equal(legStats.lost, 2)
      assert.equal(legStats.recovered, 2)
    } finally {
      await pair.dispose()
    }
  })

  it('duplicates are suppressed and corrupt frames rejected', async () => {
    const pair = new Pair(new BondedUplinkConfig(), ['wifi'])
    try {
      const data = bytes(3000)
      await pair.a.send(data)
      await pump()
      const before = [...pair.received]
      const firstData = (pair.aLegs.get('wifi') as FakeLeg).sent.find(
        (packet) => BondPacket.tryDecode(packet)?.kind === 'data',
      ) as Uint8Array
      const receiver = pair.bLegs.get('wifi') as FakeLeg

      receiver.inject(firstData)
      await pump()
      assert.deepEqual(pair.received, before)
      assert.equal(pair.b.stats.duplicates, 1)

      const corrupt = Uint8Array.from(firstData)
      corrupt[corrupt.length - 1] ^= 0xFF
      receiver.inject(corrupt)
      await pump()
      assert.deepEqual(pair.received, before)
      assert.equal(pair.b.stats.corrupt, 1)
    } finally {
      await pair.dispose()
    }
  })

  it('a dead leg is marked down and the stream fails over', async () => {
    const pair = new Pair(
      new BondedUplinkConfig({ maxConsecutiveFailures: 2 }),
      ['wifi', 'cellular'],
    )
    try {
      const first = bytes(3000, 11)
      await pair.a.send(first)
      await pump()
      assert.deepEqual(pair.received, [...first])

      ;(pair.aLegs.get('wifi') as FakeLeg).failSends = true
      const second = bytes(6000, 22)
      await pair.a.send(second)
      await pump()
      assert.deepEqual(pair.received, [...first, ...second])
      const wifi = pair.a.legStats.find((leg) => leg.id === 'wifi') as BondedLegStats
      const cellular = pair.a.legStats.find((leg) => leg.id === 'cellular') as BondedLegStats
      assert.equal(wifi.isDown, true)
      assert.equal(wifi.failedSends, 2)
      assert.ok(cellular.sent > 0)
      assert.equal(cellular.acked, 6)
    } finally {
      await pair.dispose()
    }
  })

  it('an epoch reset restarts ordering and ignores stale packets', async () => {
    const pair = new Pair(new BondedUplinkConfig(), ['wifi'])
    try {
      const first = bytes(2500, 33)
      const second = bytes(2500, 44)
      await pair.a.send(first)
      await pump()
      const stale = (pair.aLegs.get('wifi') as FakeLeg).sent.find(
        (packet) => BondPacket.tryDecode(packet)?.kind === 'data',
      ) as Uint8Array

      pair.a.beginEpoch()
      await pair.a.send(second)
      await pump()
      assert.equal(pair.a.epoch, 1)
      assert.equal(pair.a.nextSequence, 3)
      assert.deepEqual(pair.received, [...first, ...second])

      const lengthAfterReset = pair.received.length
      ;(pair.bLegs.get('wifi') as FakeLeg).inject(stale)
      await pump()
      assert.equal(pair.received.length, lengthAfterReset)
      assert.equal(pair.b.stats.staleEpochs, 1)
    } finally {
      await pair.dispose()
    }
  })

  it('the reorder buffer stays bounded and drops ask for the gap', async () => {
    const uplink = new BondedUplink({
      config: new BondedUplinkConfig({
        reorderBufferSize: 4,
        fecGroupSize: 0,
        nackGapThreshold: 0,
      }),
    })
    const leg = new FakeLeg('wifi')
    leg.holdSends = true
    uplink.registerLeg('wifi', leg)
    const received: number[] = []
    const unsubscribe = uplink.onInbound((chunk) => received.push(...chunk))
    try {
      for (let seq = 1; seq <= 10; seq++) {
        uplink.handleInbound(
          'wifi',
          new BondPacket({
            kind: 'data',
            epoch: 0,
            seq,
            timestampUs: seq,
            payload: Uint8Array.from([seq]),
          }).encode(),
        )
      }
      await pump()
      assert.equal(uplink.stats.maxBuffered, 3)
      assert.equal(uplink.stats.dropped, 7)
      assert.equal(uplink.stats.buffered, 3)
      assert.deepEqual(received, [])
      assert.ok(
        leg.held.some((packet) => BondPacket.tryDecode(packet)?.kind === 'nack'),
      )

      uplink.handleInbound(
        'wifi',
        new BondPacket({
          kind: 'data',
          epoch: 0,
          seq: 0,
          timestampUs: 0,
          payload: Uint8Array.from([0]),
        }).encode(),
      )
      await pump()
      assert.deepEqual(received, [0, 1, 2, 3])
      assert.equal(uplink.stats.buffered, 0)
    } finally {
      unsubscribe()
      await uplink.close()
    }
  })

  it('aggregate and per-leg stats count data, parity and acks', async () => {
    const pair = new Pair(new BondedUplinkConfig(), ['wifi'])
    try {
      await pair.a.send(bytes(8000))
      await pump()
      const stats = pair.a.stats
      assert.equal(stats.chunksSent, 8)
      assert.equal(stats.paritySent, 1)
      assert.equal(stats.bytesSent, 8000)
      assert.equal(stats.acksReceived, 8)
      const leg = pair.a.legStats[0]
      assert.equal(leg.sent, 9)
      assert.equal(leg.acked, 8)
      assert.equal(leg.paritySent, 1)
      assert.equal(leg.health, 'online')
    } finally {
      await pair.dispose()
    }
  })

  it('a leg whose transport is not open fails over without sending', async () => {
    const uplink = new BondedUplink({
      config: new BondedUplinkConfig({ maxConsecutiveFailures: 1, fecGroupSize: 0 }),
    })
    const closed = new FakeLeg('wifi')
    closed.isOpen = false
    const cellular = new FakeLeg('cellular')
    const sink = new FakeLeg('sink')
    closed.peer = sink
    cellular.peer = sink
    uplink.registerLeg('wifi', closed, { weight: 10 })
    uplink.registerLeg('cellular', cellular, { weight: 1 })
    try {
      await uplink.send(bytes(2500))
      await pump()
      const wifi = uplink.legStats.find((leg) => leg.id === 'wifi') as BondedLegStats
      const live = uplink.legStats.find((leg) => leg.id === 'cellular') as BondedLegStats
      assert.equal(wifi.isDown, true)
      assert.equal(wifi.failedSends, 1)
      assert.equal(closed.sent.length, 0)
      assert.equal(live.failedSends, 0)
      assert.equal(live.sent, 3)
      assert.equal(cellular.sent.length, 3)
    } finally {
      await uplink.close()
    }
  })

  it('flushFec protects a partial group and recovers its single loss', async () => {
    const pair = new Pair(new BondedUplinkConfig(), ['wifi'])
    try {
      const data = bytes(3000) // 3 chunks: no full group of 8
      ;(pair.aLegs.get('wifi') as FakeLeg).dropOnce.add('data:1')
      await pair.a.send(data)
      await pair.a.flushFec()
      await pump()
      assert.deepEqual(pair.received, [...data])
      assert.equal(pair.a.stats.paritySent, 1)
      assert.equal(pair.b.stats.fecRecovered, 1)
    } finally {
      await pair.dispose()
    }
  })

  it('requestRetransmits recovers a loss when FEC is disabled', async () => {
    const pair = new Pair(new BondedUplinkConfig({ fecGroupSize: 0 }), ['wifi'])
    try {
      const data = bytes(3000)
      ;(pair.aLegs.get('wifi') as FakeLeg).dropOnce.add('data:0')
      await pair.a.send(data)
      await pump()
      assert.ok(pair.received.length < data.length)
      pair.b.requestRetransmits({ upToSequence: pair.a.nextSequence })
      await waitUntil(() => pair.received.length >= data.length, 'retransmit recovery')
      assert.deepEqual(pair.received, [...data])
      assert.equal(pair.a.stats.retransmitsSent, 1)
    } finally {
      await pair.dispose()
    }
  })

  it('send with no live leg throws, and empty sends are no-ops', async () => {
    const uplink = new BondedUplink()
    await assert.rejects(() => uplink.send(bytes(10)), /No live bonded leg/)
    await uplink.send(new Uint8Array(0))
    assert.equal(uplink.stats.chunksSent, 0)
    await uplink.close()
  })

  it('randomized loss and reorder still reassembles byte-for-byte', async () => {
    for (let seed = 0; seed < 3; seed++) {
      let state = seed * 1234567 + 99
      const random = (): number => {
        state = (state * 1103515245 + 12345) & 0x7FFFFFFF
        return state / 0x7FFFFFFF
      }
      const pair = new Pair(new BondedUplinkConfig(), ['wifi'])
      try {
        const aLeg = pair.aLegs.get('wifi') as FakeLeg
        const bLeg = pair.bLegs.get('wifi') as FakeLeg
        aLeg.holdSends = true
        bLeg.holdSends = true
        const data = bytes(12000, 100 + seed)
        await pair.a.send(data)

        const dropped = new Set<string>()
        const deliverWithLoss = (packet: Uint8Array, target: FakeLeg) => {
          const decoded = BondPacket.tryDecode(packet)
          if (!decoded) return
          const key = `${decoded.kind}:${decoded.epoch}:${decoded.seq}`
          if (
            (decoded.kind === 'data' || decoded.kind === 'parity') &&
            !dropped.has(key) &&
            random() < 0.15
          ) {
            dropped.add(key)
            return
          }
          target.inject(packet)
        }

        for (let round = 0; round < 200; round++) {
          const toReceiver = [...aLeg.held]
          const toSender = [...bLeg.held]
          aLeg.held = []
          bLeg.held = []
          // Fisher–Yates with the seeded generator.
          for (let i = toReceiver.length - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1))
            ;[toReceiver[i], toReceiver[j]] = [toReceiver[j], toReceiver[i]]
          }
          for (let i = toSender.length - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1))
            ;[toSender[i], toSender[j]] = [toSender[j], toSender[i]]
          }
          for (const packet of toReceiver) deliverWithLoss(packet, bLeg)
          for (const packet of toSender) deliverWithLoss(packet, aLeg)
          await pump(3)
          if (pair.received.length >= data.length) break
          if (aLeg.held.length === 0 && bLeg.held.length === 0) {
            pair.b.requestRetransmits({ upToSequence: pair.a.nextSequence })
            await pump(3)
          }
        }
        assert.deepEqual(pair.received, [...data], `randomized seed ${seed}`)
      } finally {
        await pair.dispose()
      }
    }
  })
})
