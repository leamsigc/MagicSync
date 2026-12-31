import { describe, it, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { startIngest, parseConfig, type RunningIngest } from '../src/ingest.ts'
import { encodeAmf0, ecmaArray } from '../src/amf0.ts'
import { MESSAGE_TYPES } from '../src/rtmp.ts'
import { SyntheticClient } from './rtmp-client.ts'

let running: RunningIngest | null = null
const clients: SyntheticClient[] = []

async function start(keys: string[]): Promise<RunningIngest> {
  running = await startIngest({ bind: '127.0.0.1', port: 0, httpPort: 0, keys })
  return running
}

async function connect(): Promise<SyntheticClient> {
  const client = await SyntheticClient.connect(running!.rtmpPort)
  clients.push(client)
  return client
}

afterEach(async () => {
  for (const client of clients) client.destroy()
  clients.length = 0
  await running?.close()
  running = null
})

describe('parseConfig', () => {
  it('reads flags and env, defaulting to 1935/8080', () => {
    assert.deepEqual(parseConfig([], {}), {
      bind: '0.0.0.0',
      port: 1935,
      httpPort: 8080,
      keys: [],
    })
    assert.deepEqual(
      parseConfig(['--port', '1936', '--http-port', '8081', '--keys', 'a, b'], {}),
      { bind: '0.0.0.0', port: 1936, httpPort: 8081, keys: ['a', 'b'] },
    )
    assert.equal(parseConfig([], { MAGICSYNC_INGEST_PORT: '1940' }).port, 1940)
    assert.deepEqual(parseConfig([], { MAGICSYNC_INGEST_KEYS: 'k1,k2' }).keys, ['k1', 'k2'])
  })
})

describe('publish flow', () => {
  it('right key gets _result, createStream 1, onStatus Publish.Start, then media accepted', async () => {
    await start(['good-key'])
    const client = await connect()
    const connectResult = await client.connectCommand()
    const info = connectResult.args[1] as Record<string, unknown>
    assert.equal(info.code, 'NetConnection.Connect.Success')
    const streamId = await client.createStream()
    assert.equal(streamId, 1)
    const status = await client.publish('good-key', streamId)
    assert.equal((status.args[1] as Record<string, unknown>).code, 'NetStream.Publish.Start')
    assert.equal(running!.hub.count, 1)

    client.sendMessage(MESSAGE_TYPES.scriptData, streamId, 0, encodeAmf0(ecmaArray([['@setDataFrame', 'onMetaData']])))
    client.sendMessage(MESSAGE_TYPES.audio, streamId, 40, Buffer.from([0xa1, 0x00, 1, 2]))
    client.sendMessage(MESSAGE_TYPES.video, streamId, 40, Buffer.from([0x17, 0x00, 1, 2]))

    // Give the server a tick to record media.
    await new Promise((r) => setTimeout(r, 50))
    const state = running!.hub.get('good-key')
    assert.ok(state)
    assert.equal(state.messagesReceived, 3)
    assert.ok(state.audioSequenceHeader)
    assert.ok(state.videoSequenceHeader)
  })

  it('wrong key gets an error onStatus and the socket is closed', async () => {
    await start(['good-key'])
    const client = await connect()
    await client.connectCommand()
    const streamId = await client.createStream()
    const status = await client.publish('bad-key', streamId)
    const info = status.args[1] as Record<string, unknown>
    assert.equal(info.level, 'error')
    assert.ok(info.code === 'NetStream.Publish.Denied' || info.code === 'NetStream.Publish.BadName')
    await client.waitClosed()
    assert.equal(running!.hub.count, 0)
  })

  it('no configured keys denies every publish (fail-closed)', async () => {
    await start([])
    const client = await connect()
    await client.connectCommand()
    const streamId = await client.createStream()
    const status = await client.publish('anything', streamId)
    assert.equal((status.args[1] as Record<string, unknown>).code, 'NetStream.Publish.Denied')
    await client.waitClosed()
  })

  it('second publisher with the same key is rejected', async () => {
    await start(['dup-key'])
    const first = await connect()
    await first.publishAndExpectStart('dup-key')

    const second = await connect()
    await second.connectCommand()
    const streamId = await second.createStream()
    const status = await second.publish('dup-key', streamId)
    const info = status.args[1] as Record<string, unknown>
    assert.equal(info.level, 'error')
    await second.waitClosed()
    assert.equal(running!.hub.count, 1)
    assert.equal(first.closed, false, 'first publisher should stay connected')
  })

  it('releaseStream / FCPublish / unknown commands get _result for nonzero txid', async () => {
    await start(['k1'])
    const client = await connect()
    await client.connectCommand()
    client.sendCommand('releaseStream', 9, ['live/k1'])
    assert.equal((await client.waitFor((c) => c.txid === 9)).name, '_result')
    client.sendCommand('FCPublish', 10, ['live/k1'])
    assert.equal((await client.waitFor((c) => c.txid === 10)).name, '_result')
    client.sendCommand('someUnknownCommand', 11, [null])
    assert.equal((await client.waitFor((c) => c.txid === 11)).name, '_result')
  })
})
