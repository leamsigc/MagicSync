import { describe, it, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { startIngest, type RunningIngest } from '../src/ingest.ts'
import { buildHandshakeResponse, HANDSHAKE_PACKET_SIZE } from '../src/rtmp.ts'
import { SyntheticClient } from './rtmp-client.ts'

let running: RunningIngest | null = null
afterEach(async () => {
  await running?.close()
  running = null
})

describe('handshake', () => {
  it('buildHandshakeResponse returns S0(3) + S1 + S2 echoing C1', () => {
    const c1 = Buffer.alloc(HANDSHAKE_PACKET_SIZE, 0x42)
    const response = buildHandshakeResponse(c1)
    assert.equal(response.length, 1 + 2 * HANDSHAKE_PACKET_SIZE)
    assert.equal(response[0], 3)
    assert.equal(response[1], 0) // S1 time
    assert.deepEqual(response.subarray(1 + HANDSHAKE_PACKET_SIZE), c1)
  })

  it('synthetic client completes handshake and receives valid S0/S1/S2', async () => {
    running = await startIngest({ bind: '127.0.0.1', port: 0, httpPort: 0, keys: ['k1'] })
    const client = await SyntheticClient.connect(running.rtmpPort)
    try {
      assert.ok(client.handshake)
      assert.equal(client.handshake.s0, 3)
      assert.equal(client.handshake.s1.length, HANDSHAKE_PACKET_SIZE)
      assert.equal(client.handshake.s1.readUInt32BE(0), 0)
      assert.deepEqual(client.handshake.s2, client.handshake.c1)
      // A connect command should now work, proving the handshake completed.
      const result = await client.connectCommand()
      assert.equal(result.name, '_result')
    } finally {
      client.destroy()
    }
  })
})
