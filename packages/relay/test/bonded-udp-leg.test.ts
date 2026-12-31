import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createSocket } from 'node:dgram'

import { BondedUdpLeg } from '../src/bonded-udp-leg.ts'
import { BondedUplink } from '../src/bonded-uplink.ts'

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

function bytes(length: number, seed = 7): Uint8Array {
  let state = seed * 2654435761 + 1
  const out = new Uint8Array(length)
  for (let i = 0; i < length; i++) {
    state = (state * 1103515245 + 12345) & 0x7FFFFFFF
    out[i] = state % 256
  }
  return out
}

describe('BondedUdpLeg', () => {
  it('binds, learns its peer from the first datagram and replies', async () => {
    const a = await BondedUdpLeg.bind({ id: 'wifi', address: '127.0.0.1' })
    const b = await BondedUdpLeg.bind({ id: 'cellular', address: '127.0.0.1' })
    try {
      assert.equal(a.isOpen, true)
      assert.equal(a.localAddress, '127.0.0.1')
      assert.ok(a.localPort > 0)
      assert.equal(b.peerAddress, null)
      assert.equal(b.peerPort, null)

      a.setPeer(b.localAddress, b.localPort)
      const first = new Promise<Uint8Array>((resolve) => {
        b.onBytes((data) => resolve(data))
      })
      assert.equal(await a.send(Uint8Array.from([1, 2, 3, 4])), true)
      assert.deepEqual([...(await first)], [1, 2, 3, 4])

      // The receiver adopted the sender from the first datagram.
      assert.equal(b.peerAddress, a.localAddress)
      assert.equal(b.peerPort, a.localPort)

      const reply = new Promise<Uint8Array>((resolve) => {
        a.onBytes((data) => resolve(data))
      })
      assert.equal(await b.send(Uint8Array.from([9, 8, 7])), true)
      assert.deepEqual([...(await reply)], [9, 8, 7])
      assert.ok(b.datagramsReceived >= 1)
      assert.ok(a.bytesSent > 0)
    } finally {
      await a.close()
      await b.close()
    }
    assert.equal(a.isOpen, false)
    assert.equal(await a.send(Uint8Array.from([1])), false)
  })

  it('send without a peer returns false and half an endpoint is rejected', async () => {
    const leg = await BondedUdpLeg.bind({ id: 'wifi', address: '127.0.0.1' })
    try {
      assert.equal(await leg.send(Uint8Array.from([1])), false)
      assert.throws(() => leg.setPeer('127.0.0.1', 0), RangeError)
    } finally {
      await leg.close()
    }
    await assert.rejects(
      () => BondedUdpLeg.bind({ id: 'x', address: '127.0.0.1', peerAddress: '127.0.0.1' }),
      /together/,
    )
    await assert.rejects(
      () => BondedUdpLeg.bind({ id: '', address: '127.0.0.1' }),
      /non-empty/,
    )
  })

  it('rejects datagrams that do not come from the configured peer', async () => {
    const receiver = await BondedUdpLeg.bind({
      id: 'wifi',
      address: '127.0.0.1',
      peerAddress: '127.0.0.1',
      peerPort: 1, // nobody legitimately uses port 1
    })
    const rogue = createSocket({ type: 'udp4' })
    try {
      await new Promise<void>((resolve) => rogue.bind(0, '127.0.0.1', resolve))
      rogue.send(Uint8Array.from([1, 2]), receiver.localPort, '127.0.0.1')
      await waitUntil(() => receiver.rejectedDatagrams >= 1, 'rejected datagram')
      assert.equal(receiver.datagramsReceived, 0)
    } finally {
      rogue.close()
      await receiver.close()
    }
  })

  it('carries a byte stream through BondedUplink over real UDP', async () => {
    const senderLeg = await BondedUdpLeg.bind({ id: 'wifi', address: '127.0.0.1' })
    const receiverLeg = await BondedUdpLeg.bind({ id: 'wifi', address: '127.0.0.1' })
    senderLeg.setPeer(receiverLeg.localAddress, receiverLeg.localPort)
    receiverLeg.setPeer(senderLeg.localAddress, senderLeg.localPort)
    const sender = new BondedUplink()
    const receiver = new BondedUplink()
    sender.registerLeg('wifi', senderLeg)
    receiver.registerLeg('wifi', receiverLeg)
    const received: number[] = []
    const unsubscribe = receiver.onInbound((chunk) => received.push(...chunk))
    try {
      const data = bytes(8000)
      await sender.send(data)
      await waitUntil(() => received.length >= data.length, 'UDP reassembled stream')
      assert.deepEqual(received, [...data])
      assert.equal(receiver.stats.deliveredChunks, 8)
      assert.equal(receiver.stats.corrupt, 0)
      assert.ok(receiverLeg.datagramsReceived >= 8)
    } finally {
      unsubscribe()
      await sender.close()
      await receiver.close()
    }
  })
})
