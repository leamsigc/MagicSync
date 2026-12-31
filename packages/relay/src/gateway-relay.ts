#!/usr/bin/env node
/**
 * Far end of a bonded gateway uplink: reassembles multiple UDP legs and
 * forwards the stream to one normal TCP ingest.
 *
 * Ported from `tool/bonded_ingest_bridge.dart` in MagicSync-live.
 *
 * ```bash
 * node src/gateway-relay.ts \
 *   --bind 0.0.0.0 --leg wifi:41000 --leg cellular:41001 \
 *   --ingest 127.0.0.1:1935
 * ```
 */

import { pathToFileURL } from 'node:url'

import { BondedUdpLeg } from './bonded-udp-leg.ts'
import { BondedIngestBridge } from './bonded-ingest-bridge.ts'
import { BondedUplink } from './bonded-uplink.ts'

export interface GatewayLegConfig {
  id: string
  port: number
}

export interface GatewayRelayConfig {
  bind: string
  legs: GatewayLegConfig[]
  ingestHost: string
  ingestPort: number
  retryMs: number
}

export const GATEWAY_RELAY_USAGE =
  'Usage: node src/gateway-relay.ts [--bind 0.0.0.0] --leg id:port [--leg id:port ...] --ingest host:port [--retry-ms 1000]'

export function parseGatewayRelayArgs(args: string[]): GatewayRelayConfig | 'help' {
  let bind = '0.0.0.0'
  const legs: GatewayLegConfig[] = []
  let ingest: string | undefined
  let retryMs = 1000

  const nextValue = (index: number, flag: string): string => {
    const value = args[index + 1]
    if (value === undefined) throw new Error(`${flag} requires a value`)
    return value
  }

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--bind':
        bind = nextValue(i, '--bind')
        i++
        break
      case '--leg': {
        const value = nextValue(i, '--leg')
        i++
        const split = value.lastIndexOf(':')
        if (split <= 0) throw new Error(`Bad --leg "${value}"; expected id:port.`)
        const port = Number(value.substring(split + 1))
        if (!Number.isInteger(port) || port < 0 || port > 65535) {
          throw new Error(`Bad --leg "${value}"; expected id:port.`)
        }
        legs.push({ id: value.substring(0, split), port })
        break
      }
      case '--ingest':
        ingest = nextValue(i, '--ingest')
        i++
        break
      case '--retry-ms': {
        retryMs = Number(nextValue(i, '--retry-ms'))
        i++
        if (!Number.isInteger(retryMs) || retryMs < 0) {
          throw new Error(`Bad --retry-ms "${retryMs}"; expected a non-negative integer.`)
        }
        break
      }
      case '--help':
      case '-h':
        return 'help'
      default:
        throw new Error(`Unknown argument ${args[i]}`)
    }
  }

  if (legs.length === 0 || ingest === undefined) {
    throw new Error('At least one --leg and --ingest are required.')
  }
  const ingestSplit = ingest.lastIndexOf(':')
  if (ingestSplit <= 0) throw new Error(`Bad --ingest "${ingest}"; expected host:port.`)
  const ingestPort = Number(ingest.substring(ingestSplit + 1))
  if (!Number.isInteger(ingestPort) || ingestPort <= 0 || ingestPort > 65535) {
    throw new Error(`Bad --ingest "${ingest}"; expected host:port.`)
  }
  return {
    bind,
    legs,
    ingestHost: ingest.substring(0, ingestSplit),
    ingestPort,
    retryMs,
  }
}

export async function main(args: string[]): Promise<void> {
  let config: GatewayRelayConfig
  try {
    const parsed = parseGatewayRelayArgs(args)
    if (parsed === 'help') {
      console.log(GATEWAY_RELAY_USAGE)
      return
    }
    config = parsed
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(64)
    return
  }

  const uplink = new BondedUplink()
  for (const leg of config.legs) {
    const transport = await BondedUdpLeg.bind({
      id: leg.id,
      address: config.bind,
      port: leg.port,
      learnPeer: true,
      interfaceName: leg.id,
    })
    uplink.registerLeg(leg.id, transport)
    console.log(`leg ${leg.id} listening on ${config.bind}:${leg.port}`)
  }

  const bridge = new BondedIngestBridge({
    uplink,
    ingestHost: config.ingestHost,
    ingestPort: config.ingestPort,
    retryDelayMs: config.retryMs,
  })
  await bridge.start()
  console.log(`forwarding bonded bytes to ${config.ingestHost}:${config.ingestPort}`)

  const statsTimer = setInterval(() => {
    const s = uplink.stats
    console.log(
      `to_ingest=${bridge.bytesToIngest} from_ingest=${bridge.bytesFromIngest} ` +
        `chunks=${s.chunksSent} delivered=${s.deliveredChunks} ` +
        `fec=${s.fecRecovered} retx=${s.retransmitRecovered} ` +
        `reconnects=${bridge.reconnects} legs=${s.legs.length}`,
    )
  }, 5000)
  statsTimer.unref?.()

  await new Promise<void>((resolve) => {
    process.once('SIGINT', () => {
      console.log('stopping.')
      clearInterval(statsTimer)
      void bridge.stop().then(async () => {
        await uplink.close()
        resolve()
      })
    })
  })
  process.exit(0)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main(process.argv.slice(2))
}
