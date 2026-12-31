import { describe, it, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { startIngest, type RunningIngest } from '../src/ingest.ts'
import { encodeAmf0, ecmaArray } from '../src/amf0.ts'
import { MESSAGE_TYPES } from '../src/rtmp.ts'
import { SyntheticClient, fetchWithTimeout } from './rtmp-client.ts'

let running: RunningIngest | null = null
const clients: SyntheticClient[] = []

afterEach(async () => {
  for (const client of clients) client.destroy()
  clients.length = 0
  await running?.close()
  running = null
})

async function publishSample(key: string): Promise<number> {
  const client = await SyntheticClient.connect(running!.rtmpPort)
  clients.push(client)
  const streamId = await client.publishAndExpectStart(key)
  // Metadata, then sequence headers, then regular media.
  client.sendMessage(MESSAGE_TYPES.scriptData, streamId, 0, encodeAmf0(ecmaArray([['@setDataFrame', 'onMetaData']])))
  client.sendMessage(MESSAGE_TYPES.audio, streamId, 40, Buffer.from([0xa1, 0x00, 0xaa, 0xbb]))
  client.sendMessage(MESSAGE_TYPES.video, streamId, 40, Buffer.from([0x17, 0x00, 0xcc, 0xdd]))
  client.sendMessage(MESSAGE_TYPES.audio, streamId, 80, Buffer.from([0xa1, 0x01, 1, 2, 3]))
  client.sendMessage(MESSAGE_TYPES.video, streamId, 80, Buffer.from([0x17, 0x01, 4, 5, 6]))
  await new Promise((r) => setTimeout(r, 50))
  return streamId
}

interface ParsedTag {
  type: number
  size: number
  timestamp: number
  payload: Buffer
  previousTagSize: number
}

function parseFlv(body: Buffer): { header: Buffer; tags: ParsedTag[] } {
  assert.ok(body.length >= 13, 'body too short for FLV header')
  const header = body.subarray(0, 13)
  assert.deepEqual([...header.subarray(0, 3)], [0x46, 0x4c, 0x56])
  assert.equal(header[3], 1)
  assert.equal(header[4], 0x05)
  assert.equal(header.readUInt32BE(5), 9)
  assert.equal(header.readUInt32BE(9), 0)
  const tags: ParsedTag[] = []
  let offset = 13
  while (offset + 11 <= body.length) {
    const type = body[offset]!
    const size = body.readUIntBE(offset + 1, 3)
    const timestamp = body.readUIntBE(offset + 4, 3) | (body[offset + 7]! << 24)
    if (offset + 11 + size + 4 > body.length) break
    const payload = Buffer.from(body.subarray(offset + 11, offset + 11 + size))
    const previousTagSize = body.readUInt32BE(offset + 11 + size)
    tags.push({ type, size, timestamp, payload, previousTagSize })
    offset += 11 + size + 4
  }
  return { header, tags }
}

describe('HTTP-FLV', () => {
  it('health endpoint reports ok and stream count', async () => {
    running = await startIngest({ bind: '127.0.0.1', port: 0, httpPort: 0, keys: ['k1'] })
    const before = await (await fetchWithTimeout(`http://127.0.0.1:${running.httpPort}/health`)).json() as Record<string, unknown>
    assert.deepEqual(before, { ok: true, streams: 0 })
    await publishSample('k1')
    const after = await (await fetchWithTimeout(`http://127.0.0.1:${running.httpPort}/health`)).json() as Record<string, unknown>
    assert.deepEqual(after, { ok: true, streams: 1 })
  })

  it('serves FLV header and published tags in order with valid PreviousTagSize', async () => {
    running = await startIngest({ bind: '127.0.0.1', port: 0, httpPort: 0, keys: ['k1'] })
    await publishSample('k1')

    const controller = new AbortController()
    const response = await fetch(`http://127.0.0.1:${running.httpPort}/live/k1.flv`, { signal: controller.signal })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'video/x-flv')
    assert.equal(response.headers.get('access-control-allow-origin'), '*')
    assert.equal(response.headers.get('cache-control'), 'no-cache')
    const reader = response.body!.getReader()
    const chunks: Buffer[] = []
    // The stream stays open; read until the 5 replayed tags have arrived.
    const deadline = Date.now() + 3000
    while (Date.now() < deadline) {
      const result = await Promise.race([
        reader.read(),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 200)),
      ])
      if (!result) {
        if (Buffer.concat(chunks).length >= 13 && parseFlv(Buffer.concat(chunks)).tags.length >= 5) break
        continue
      }
      if (result.done) break
      chunks.push(Buffer.from(result.value))
      if (Buffer.concat(chunks).length >= 13 && parseFlv(Buffer.concat(chunks)).tags.length >= 5) break
    }
    controller.abort()
    const { tags } = parseFlv(Buffer.concat(chunks))
    assert.ok(tags.length >= 5, `expected at least 5 tags, got ${tags.length}`)
    assert.deepEqual(tags.slice(0, 5).map((t) => t.type), [18, 8, 9, 8, 9])
    assert.deepEqual(tags.slice(0, 5).map((t) => t.timestamp), [0, 40, 40, 80, 80])
    for (const tag of tags) assert.equal(tag.previousTagSize, 11 + tag.size)
    assert.deepEqual(tags[1]!.payload, Buffer.from([0xa1, 0x00, 0xaa, 0xbb]))
    assert.deepEqual(tags[4]!.payload, Buffer.from([0x17, 0x01, 4, 5, 6]))
  })

  it('404s after waiting when there is no publisher', async () => {
    running = await startIngest({ bind: '127.0.0.1', port: 0, httpPort: 0, keys: ['k1'] })
    const started = Date.now()
    const response = await fetchWithTimeout(`http://127.0.0.1:${running.httpPort}/live/nope.flv`, 8000)
    assert.equal(response.status, 404)
    assert.ok(Date.now() - started >= 4000, 'should wait before 404ing')
    const body = await response.json() as Record<string, unknown>
    assert.equal(body.ok, false)
  })

  it('publisher disconnect ends subscriber responses cleanly', async () => {
    running = await startIngest({ bind: '127.0.0.1', port: 0, httpPort: 0, keys: ['k1'] })
    const client = await SyntheticClient.connect(running.rtmpPort)
    clients.push(client)
    await client.publishAndExpectStart('k1')
    const response = await fetch(`http://127.0.0.1:${running.httpPort}/live/k1.flv`)
    assert.equal(response.status, 200)
    const reader = response.body!.getReader()
    let received = 0
    while (received < 13) {
      const chunk = await reader.read()
      assert.ok(!chunk.done, 'FLV response ended before header')
      received += chunk.value?.length ?? 0
    }
    client.destroy()
    // The server should end the response once the publisher is gone.
    const deadline = Date.now() + 3000
    let done = false
    while (!done && Date.now() < deadline) {
      const result = await reader.read()
      done = result.done
    }
    assert.ok(done, 'FLV response should end after publisher disconnect')
  })
})
