import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { ChunkReader, encodeMessage, MESSAGE_TYPES } from '../src/rtmp.ts'

function write24(buf: Buffer, offset: number, value: number): void {
  buf[offset] = (value >> 16) & 0xff
  buf[offset + 1] = (value >> 8) & 0xff
  buf[offset + 2] = value & 0xff
}

function fmt1(csid: number, delta: number, length: number, type: number, payload: Buffer): Buffer {
  const header = Buffer.alloc(7)
  write24(header, 0, delta)
  write24(header, 3, length)
  header[6] = type
  return Buffer.concat([Buffer.from([(1 << 6) | csid]), header, payload])
}

function fmt2(csid: number, delta: number, payload: Buffer): Buffer {
  const header = Buffer.alloc(3)
  write24(header, 0, delta)
  return Buffer.concat([Buffer.from([(2 << 6) | csid]), header, payload])
}

function fmt3(csid: number, payload: Buffer): Buffer {
  return Buffer.concat([Buffer.from([(3 << 6) | csid]), payload])
}

describe('chunk reader/writer', () => {
  it('reassembles a large message split across 128-byte chunks', () => {
    const payload = Buffer.alloc(300)
    for (let i = 0; i < payload.length; i++) payload[i] = i & 0xff
    const wire = encodeMessage({ type: MESSAGE_TYPES.video, streamId: 1, timestamp: 1234, payload })
    const reader = new ChunkReader()
    const messages = reader.push(wire)
    assert.equal(messages.length, 1)
    assert.equal(messages[0]!.timestamp, 1234)
    assert.equal(messages[0]!.type, MESSAGE_TYPES.video)
    assert.deepEqual(messages[0]!.payload, payload)
  })

  it('handles a multi-message sequence', () => {
    const wire = Buffer.concat([
      encodeMessage({ type: MESSAGE_TYPES.audio, streamId: 1, timestamp: 0, payload: Buffer.from([1, 2]) }),
      encodeMessage({ type: MESSAGE_TYPES.video, streamId: 1, timestamp: 40, payload: Buffer.from([3, 4]) }),
      encodeMessage({ type: MESSAGE_TYPES.scriptData, streamId: 1, timestamp: 80, payload: Buffer.from([5]) }),
    ])
    const messages = new ChunkReader().push(wire)
    assert.deepEqual(messages.map((m) => m.type), [8, 9, 18])
    assert.deepEqual(messages.map((m) => m.timestamp), [0, 40, 80])
  })

  it('applies Set Chunk Size to subsequent chunks', () => {
    const size = Buffer.alloc(4)
    size.writeUInt32BE(64, 0)
    const reader = new ChunkReader()
    const first = reader.push(encodeMessage({ type: MESSAGE_TYPES.chunkSize, streamId: 0, timestamp: 0, payload: size }))
    assert.equal(first.length, 1)
    assert.equal(reader.chunkSize, 64)
    const payload = Buffer.alloc(150, 7)
    const messages = reader.push(encodeMessage({ type: MESSAGE_TYPES.video, streamId: 1, timestamp: 10, payload, chunkSize: 64 }))
    assert.equal(messages.length, 1)
    assert.deepEqual(messages[0]!.payload, payload)
  })

  it('decodes fmt1/fmt2 delta timestamps and fmt3 fresh messages', () => {
    const reader = new ChunkReader()
    const first = reader.push(
      encodeMessage({ csid: 3, type: MESSAGE_TYPES.video, streamId: 1, timestamp: 1000, payload: Buffer.from([0xaa, 0xbb]) }),
    )
    assert.equal(first[0]!.timestamp, 1000)
    const second = reader.push(fmt1(3, 40, 2, MESSAGE_TYPES.video, Buffer.from([0xcc, 0xdd])))
    assert.equal(second[0]!.timestamp, 1040)
    const third = reader.push(fmt2(3, 30, Buffer.from([0xee, 0xff])))
    assert.equal(third[0]!.timestamp, 1070)
    assert.equal(third[0]!.type, MESSAGE_TYPES.video)
    const fourth = reader.push(fmt3(3, Buffer.from([1, 2])))
    assert.equal(fourth[0]!.timestamp, 1100)
    assert.deepEqual(fourth[0]!.payload, Buffer.from([1, 2]))
  })

  it('reassembles messages delivered one byte at a time', () => {
    const payload = Buffer.alloc(200)
    for (let i = 0; i < payload.length; i++) payload[i] = (i * 3) & 0xff
    const wire = encodeMessage({ type: MESSAGE_TYPES.video, streamId: 1, timestamp: 500, payload })
    const reader = new ChunkReader()
    const messages: ReturnType<ChunkReader['push']> = []
    for (const byte of wire) messages.push(...reader.push(Buffer.from([byte])))
    assert.equal(messages.length, 1)
    assert.deepEqual(messages[0]!.payload, payload)
    assert.equal(messages[0]!.timestamp, 500)
  })

  it('decodes extended timestamps above 0xFFFFFF', () => {
    const timestamp = 0x1_000_010
    const messages = new ChunkReader().push(
      encodeMessage({ type: MESSAGE_TYPES.video, streamId: 1, timestamp, payload: Buffer.from([1, 2, 3]) }),
    )
    assert.equal(messages[0]!.timestamp, timestamp)
  })

  it('handles csid >= 64 (two-byte basic header)', () => {
    const messages = new ChunkReader().push(
      encodeMessage({ csid: 70, type: MESSAGE_TYPES.audio, streamId: 2, timestamp: 7, payload: Buffer.from([9, 9]) }),
    )
    assert.equal(messages[0]!.csid, 70)
    assert.equal(messages[0]!.streamId, 2)
  })
})
