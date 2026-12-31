import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import {
  BOND_HEADER_SIZE,
  BondPacket,
  bondCrc32,
  bondCrc32Parts,
} from '../src/bonded-protocol.ts'

describe('BondPacket encode / tryDecode', () => {
  it('round-trips every kind with all header fields', () => {
    for (const kind of ['data', 'parity', 'ack', 'nack'] as const) {
      const original = new BondPacket({
        kind,
        epoch: 42,
        seq: 7,
        timestampUs: 1_700_000_000_000_000,
        payload: Uint8Array.from([9, 8, 7, 6]),
        groupSize: kind === 'parity' ? 8 : 0,
        retransmit: kind === 'data',
      })
      const decoded = BondPacket.tryDecode(original.encode())
      assert.ok(decoded)
      assert.equal(decoded.kind, kind)
      assert.equal(decoded.epoch, 42)
      assert.equal(decoded.seq, 7)
      assert.equal(decoded.timestampUs, 1_700_000_000_000_000)
      assert.deepEqual(decoded.payload, Uint8Array.from([9, 8, 7, 6]))
      assert.equal(decoded.groupSize, kind === 'parity' ? 8 : 0)
      assert.equal(decoded.retransmit, kind === 'data')
    }
  })

  it('round-trips an empty payload', () => {
    const decoded = BondPacket.tryDecode(
      new BondPacket({
        kind: 'ack',
        epoch: 0,
        seq: 0,
        timestampUs: 0,
        payload: new Uint8Array(0),
      }).encode(),
    )
    assert.ok(decoded)
    assert.equal(decoded.payload.length, 0)
    assert.equal(decoded.retransmit, false)
    assert.equal(decoded.groupSize, 0)
  })

  it('matches the golden bytes derived from the Dart layout', () => {
    // Header fields only (CRC computed independently in Python via
    // binascii.crc32 over bytes 4..23 + payload):
    // magic 0xB0, version 1, kind data, flags 0, epoch 1, seq 2,
    // timestampUs 3, payloadLength 3, groupSize 0, crc32 0x170fe18a.
    const encoded = new BondPacket({
      kind: 'data',
      epoch: 1,
      seq: 2,
      timestampUs: 3,
      payload: Uint8Array.from([1, 2, 3]),
    }).encode()
    assert.deepEqual(
      [...encoded],
      [
        176, 1, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0,
        138, 225, 15, 23, 1, 2, 3,
      ],
    )
    assert.equal(encoded.length, BOND_HEADER_SIZE + 3)
  })

  it('rejects short buffers, bad magic, bad version and bad kind', () => {
    const good = new BondPacket({
      kind: 'data',
      epoch: 1,
      seq: 1,
      timestampUs: 1,
      payload: Uint8Array.from([1]),
    }).encode()

    assert.equal(BondPacket.tryDecode(new Uint8Array(10)), null)
    assert.equal(BondPacket.tryDecode(good.subarray(0, BOND_HEADER_SIZE - 1)), null)

    const badMagic = Uint8Array.from(good)
    badMagic[0] = 0xB1
    assert.equal(BondPacket.tryDecode(badMagic), null)

    const badVersion = Uint8Array.from(good)
    badVersion[1] = 2
    assert.equal(BondPacket.tryDecode(badVersion), null)

    const badKind = Uint8Array.from(good)
    badKind[2] = 4
    assert.equal(BondPacket.tryDecode(badKind), null)
  })

  it('rejects payload-length mismatches and CRC mismatches', () => {
    const good = new BondPacket({
      kind: 'data',
      epoch: 1,
      seq: 1,
      timestampUs: 1,
      payload: Uint8Array.from([1, 2, 3]),
    }).encode()

    assert.equal(BondPacket.tryDecode(good.subarray(0, good.length - 1)), null)
    assert.equal(BondPacket.tryDecode(Uint8Array.from([...good, 0])), null)

    const flippedPayload = Uint8Array.from(good)
    flippedPayload[flippedPayload.length - 1] ^= 0xFF
    assert.equal(BondPacket.tryDecode(flippedPayload), null)

    const flippedHeader = Uint8Array.from(good)
    flippedHeader[8] ^= 1 // seq, covered by the CRC
    assert.equal(BondPacket.tryDecode(flippedHeader), null)

    const flippedCrc = Uint8Array.from(good)
    flippedCrc[24] ^= 1
    assert.equal(BondPacket.tryDecode(flippedCrc), null)
  })

  it('throws when the payload does not fit in a uint16', () => {
    assert.throws(
      () =>
        new BondPacket({
          kind: 'data',
          epoch: 0,
          seq: 0,
          timestampUs: 0,
          payload: new Uint8Array(0x10000),
        }).encode(),
      RangeError,
    )
  })

  it('does not let later mutation of the input rewrite the packet', () => {
    const payload = Uint8Array.from([1, 2, 3])
    const packet = new BondPacket({
      kind: 'data',
      epoch: 0,
      seq: 0,
      timestampUs: 0,
      payload,
    })
    payload[0] = 99
    assert.deepEqual(packet.payload, Uint8Array.from([1, 2, 3]))
  })
})

describe('bondCrc32', () => {
  it('matches the standard CRC-32 check value for "123456789"', () => {
    assert.equal(
      bondCrc32(Uint8Array.from([...'123456789'].map((c) => c.charCodeAt(0)))),
      0xCBF43926,
    )
  })

  it('agrees across split parts and with the empty input', () => {
    const bytes = Uint8Array.from([1, 2, 3, 4, 5])
    assert.equal(
      bondCrc32Parts([bytes.subarray(0, 2), bytes.subarray(2)]),
      bondCrc32(bytes),
    )
    assert.equal(bondCrc32(new Uint8Array(0)), 0)
  })
})
