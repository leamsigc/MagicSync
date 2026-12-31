import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { createServer, type Server, type Socket } from 'node:net'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { BondedUdpLeg } from '../src/bonded-udp-leg.ts'
import { BondedIngestBridge } from '../src/bonded-ingest-bridge.ts'
import { BondedUplink } from '../src/bonded-uplink.ts'
import { parseGatewayRelayArgs } from '../src/gateway-relay.ts'

const here = dirname(fileURLToPath(import.meta.url))
const relayRoot = join(here, '..')

async function waitUntil(
  condition: () => boolean,
  what: string,
  timeoutMs = 8000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 10))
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

interface FakeIngest {
  server: Server
  port: number
  received: number[]
  accepted: Socket[]
  reply: Uint8Array
  replied: boolean
  close: () => Promise<void>
}

function startFakeIngest(reply: Uint8Array): Promise<FakeIngest> {
  const received: number[] = []
  const accepted: Socket[] = []
  let replied = false
  const server = createServer((socket) => {
    accepted.push(socket)
    socket.on('data', (data) => {
      received.push(...data)
      if (!replied) {
        replied = true
        socket.write(reply)
      }
    })
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      assert.ok(address && typeof address === 'object')
      resolve({
        server,
        port: address.port,
        received,
        accepted,
        reply,
        get replied() {
          return replied
        },
        async close() {
          for (const socket of accepted) socket.destroy()
          await new Promise<void>((done) => server.close(() => done()))
        },
      })
    })
  })
}

/** Two UDP sender legs pointed at the given relay leg ports. */
async function senderUplink(
  wifiPort: number,
  cellularPort: number,
): Promise<{ uplink: BondedUplink; legs: BondedUdpLeg[] }> {
  const wifi = await BondedUdpLeg.bind({ id: 'wifi', address: '127.0.0.1' })
  const cellular = await BondedUdpLeg.bind({ id: 'cellular', address: '127.0.0.1' })
  wifi.setPeer('127.0.0.1', wifiPort)
  cellular.setPeer('127.0.0.1', cellularPort)
  const uplink = new BondedUplink()
  uplink.registerLeg('wifi', wifi, { weight: 2 })
  uplink.registerLeg('cellular', cellular, { weight: 1 })
  return { uplink, legs: [wifi, cellular] }
}

describe('parseGatewayRelayArgs', () => {
  it('parses the documented CLI shape and defaults', () => {
    assert.deepEqual(
      parseGatewayRelayArgs([
        '--bind',
        '0.0.0.0',
        '--leg',
        'wifi:41000',
        '--leg',
        'cellular:41001',
        '--ingest',
        '127.0.0.1:1935',
      ]),
      {
        bind: '0.0.0.0',
        legs: [
          { id: 'wifi', port: 41000 },
          { id: 'cellular', port: 41001 },
        ],
        ingestHost: '127.0.0.1',
        ingestPort: 1935,
        retryMs: 1000,
      },
    )
    assert.deepEqual(
      parseGatewayRelayArgs(['--leg', 'wifi:1', '--ingest', 'h:2', '--retry-ms', '50']),
      { bind: '0.0.0.0', legs: [{ id: 'wifi', port: 1 }], ingestHost: 'h', ingestPort: 2, retryMs: 50 },
    )
    assert.equal(parseGatewayRelayArgs(['--help']), 'help')
  })

  it('rejects missing legs/ingest, bad legs and unknown arguments', () => {
    assert.throws(() => parseGatewayRelayArgs(['--ingest', 'h:1']), /At least one/)
    assert.throws(() => parseGatewayRelayArgs(['--leg', 'wifi:1']), /At least one/)
    assert.throws(() => parseGatewayRelayArgs(['--leg', 'wifi', '--ingest', 'h:1']), /Bad --leg/)
    assert.throws(() => parseGatewayRelayArgs(['--leg', 'wifi:1', '--ingest', 'noport']), /Bad --ingest/)
    assert.throws(() => parseGatewayRelayArgs(['--bogus']), /Unknown argument/)
  })
})

describe('gateway relay loopback', () => {
  it('reassembles two UDP legs into TCP, replies back, and reconnects', async () => {
    const reply = bytes(64, 200)
    const ingest = await startFakeIngest(reply)

    // Relay side: two learn-peer UDP legs on one uplink + ingest bridge,
    // exactly as gateway-relay.ts wires them.
    const receiver = new BondedUplink()
    const wifiLeg = await BondedUdpLeg.bind({
      id: 'wifi',
      address: '127.0.0.1',
      learnPeer: true,
      interfaceName: 'wifi',
    })
    const cellularLeg = await BondedUdpLeg.bind({
      id: 'cellular',
      address: '127.0.0.1',
      learnPeer: true,
      interfaceName: 'cellular',
    })
    receiver.registerLeg('wifi', wifiLeg)
    receiver.registerLeg('cellular', cellularLeg)
    const bridge = new BondedIngestBridge({
      uplink: receiver,
      ingestHost: '127.0.0.1',
      ingestPort: ingest.port,
      retryDelayMs: 50,
    })

    const { uplink: sender, legs: senderLegs } = await senderUplink(
      wifiLeg.localPort,
      cellularLeg.localPort,
    )
    const replies: number[] = []
    const unsubscribe = sender.onInbound((chunk) => replies.push(...chunk))
    try {
      await bridge.start()
      await waitUntil(() => ingest.accepted.length >= 1, 'the ingest connection')

      const payload = bytes(8000)
      await sender.send(payload)
      await waitUntil(() => ingest.received.length >= payload.length, 'payload at ingest')
      assert.deepEqual(ingest.received, [...payload])

      await waitUntil(() => replies.length >= reply.length, 'ingest reply over bonded uplink')
      assert.deepEqual(replies, [...reply])
      assert.ok(bridge.bytesToIngest >= payload.length)
      assert.equal(bridge.bytesFromIngest, reply.length)

      // Kill the TCP side; the bridge must reconnect and keep forwarding.
      ingest.accepted.at(-1)?.destroy()
      await waitUntil(() => bridge.reconnects >= 1, 'the ingest reconnect')
      await waitUntil(() => ingest.accepted.length >= 2, 'the second ingest socket')

      const second = bytes(512, 55)
      await sender.send(second)
      await waitUntil(
        () => ingest.received.length >= payload.length + second.length,
        'second payload after reconnect',
      )
      assert.deepEqual(ingest.received.slice(payload.length), [...second])
    } finally {
      unsubscribe()
      await bridge.stop()
      await sender.close()
      await receiver.close()
      for (const leg of senderLegs) await leg.close()
      await ingest.close()
    }
  })

  it('runs as a CLI process and forwards over its UDP legs', async () => {
    const reply = bytes(32, 300)
    const ingest = await startFakeIngest(reply)
    // Reserve two free UDP ports the same way the CLI would be given them.
    const freePort = async (): Promise<number> => {
      const probe = await BondedUdpLeg.bind({ id: 'probe', address: '127.0.0.1' })
      const port = probe.localPort
      await probe.close()
      return port
    }
    const wifiPort = await freePort()
    const cellularPort = await freePort()

    let child: ChildProcess | undefined
    try {
      child = spawn(
        process.execPath,
        [
          'src/gateway-relay.ts',
          '--bind',
          '127.0.0.1',
          '--leg',
          `wifi:${wifiPort}`,
          '--leg',
          `cellular:${cellularPort}`,
          '--ingest',
          `127.0.0.1:${ingest.port}`,
          '--retry-ms',
          '50',
        ],
        { cwd: relayRoot, stdio: ['ignore', 'pipe', 'pipe'] },
      )
      let output = ''
      child.stdout?.on('data', (chunk: Buffer) => {
        output += chunk.toString()
      })
      child.stderr?.on('data', (chunk: Buffer) => {
        output += chunk.toString()
      })
      await waitUntil(
        () => output.includes(`leg wifi listening on 127.0.0.1:${wifiPort}`),
        `relay startup (output so far: ${output})`,
      )
      await waitUntil(() => ingest.accepted.length >= 1, 'CLI ingest connection')

      const { uplink: sender } = await senderUplink(wifiPort, cellularPort)
      const replies: number[] = []
      const unsubscribe = sender.onInbound((chunk) => replies.push(...chunk))
      try {
        const payload = bytes(4000, 400)
        await sender.send(payload)
        await waitUntil(() => ingest.received.length >= payload.length, 'CLI payload at ingest')
        assert.deepEqual(ingest.received, [...payload])
        await waitUntil(() => replies.length >= reply.length, 'CLI reply back')
        assert.deepEqual(replies, [...reply])
      } finally {
        unsubscribe()
        await sender.close()
      }

      const exit = new Promise<number | null>((resolve) => {
        child?.once('exit', (code) => resolve(code))
      })
      child.kill('SIGINT')
      assert.equal(await exit, 0)
    } finally {
      if (child && child.exitCode === null) child.kill('SIGKILL')
      await ingest.close()
    }
  })
})
