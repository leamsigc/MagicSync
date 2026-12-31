/**
 * One real UDP path for `BondedUplink`, bound to a requested local address.
 *
 * Ported from `lib/core/networking/bonded_leg_transport_io.dart`.
 *
 * A bonded session needs one of these per physical leg on **both** ends:
 *
 * * **Gateway sender** — bind to the Wi-Fi or cellular address the phone
 *   wants this leg to use, then point it at the receiver's endpoint with
 *   `setPeer()` (or pass `peerAddress`/`peerPort` to `bind()`).
 * * **Bonded receiver** — bind to the address the legs arrive on. When no
 *   peer is configured the first inbound datagram is adopted as the peer
 *   (`learnPeer`), which covers senders behind an ephemeral NAT port.
 *
 * Datagrams carry one complete bonded packet. `chunkSize` keeps them near
 * 1 KB so they stay below the smallest path MTU; UDP loss and reordering are
 * expected and repaired by the bonded layer, not here.
 */

import { createSocket, type Socket } from 'node:dgram'
import { EventEmitter } from 'node:events'

import type { BondedLegBytesHandler, BondedLegTransport } from './bonded-uplink.ts'

export interface BondedUdpLegBindOptions {
  id: string
  /** Local address to bind. Defaults to `0.0.0.0`. */
  address?: string
  /** Local port. `0` lets the OS pick an ephemeral port. */
  port?: number
  peerAddress?: string
  peerPort?: number
  /** Defaults to `peerAddress === undefined` (learn from the first datagram). */
  learnPeer?: boolean
  /** Interface the caller intends this leg to use, for diagnostics only. */
  interfaceName?: string
  reuseAddress?: boolean
}

export class BondedUdpLeg extends EventEmitter implements BondedLegTransport {
  readonly id: string
  readonly interfaceName?: string
  private socket: Socket
  private peerAddressValue: string | null
  private peerPortValue: number | null
  private learnPeer: boolean
  private handlers = new Set<BondedLegBytesHandler>()
  private open = true
  private localAddressValue = ''
  private localPortValue = 0

  private datagramsSentCount = 0
  private datagramsReceivedCount = 0
  private bytesSentCount = 0
  private bytesReceivedCount = 0
  private rejectedCount = 0

  private constructor(options: BondedUdpLegBindOptions, socket: Socket) {
    super()
    this.id = options.id
    this.interfaceName = options.interfaceName
    this.socket = socket
    this.peerAddressValue = options.peerAddress ?? null
    this.peerPortValue = options.peerPort ?? null
    this.learnPeer = options.learnPeer ?? options.peerAddress === undefined
  }

  static async bind(options: BondedUdpLegBindOptions): Promise<BondedUdpLeg> {
    if (!options.id) throw new Error('A bonded leg needs a non-empty id')
    const port = options.port ?? 0
    if (port < 0 || port > 65535) throw new RangeError(`Expected 0..65535, got ${port}`)
    if ((options.peerAddress === undefined) !== (options.peerPort === undefined)) {
      throw new Error('peerAddress and peerPort must be provided together')
    }
    if (options.peerPort !== undefined && (options.peerPort <= 0 || options.peerPort > 65535)) {
      throw new RangeError(`Expected 1..65535, got ${options.peerPort}`)
    }
    const address = options.address ?? '0.0.0.0'
    const socket = createSocket({
      type: 'udp4',
      reuseAddr: options.reuseAddress ?? false,
    })
    const leg = new BondedUdpLeg(options, socket)
    socket.on('message', (msg, rinfo) => leg.handleMessage(msg, rinfo))
    socket.on('error', (error) => {
      // Never throw from an unhandled 'error' event on our own emitter.
      if (leg.listenerCount('error') > 0) leg.emit('error', error)
    })
    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error) => {
        socket.off('listening', onListening)
        reject(error)
      }
      const onListening = () => {
        socket.off('error', onError)
        resolve()
      }
      socket.once('error', onError)
      socket.once('listening', onListening)
      socket.bind(port, address)
    })
    const bound = socket.address()
    leg.localAddressValue = typeof bound === 'string' ? bound : bound.address
    leg.localPortValue = typeof bound === 'string' ? 0 : bound.port
    return leg
  }

  /** Address the socket is actually bound to. */
  get localAddress(): string {
    return this.localAddressValue
  }

  /** Port the socket is actually bound to. */
  get localPort(): number {
    return this.localPortValue
  }

  /** Far endpoint, once configured with `setPeer()` or learned from a datagram. */
  get peerAddress(): string | null {
    return this.peerAddressValue
  }

  get peerPort(): number | null {
    return this.peerPortValue
  }

  get datagramsSent(): number {
    return this.datagramsSentCount
  }

  get datagramsReceived(): number {
    return this.datagramsReceivedCount
  }

  get bytesSent(): number {
    return this.bytesSentCount
  }

  get bytesReceived(): number {
    return this.bytesReceivedCount
  }

  /** Datagrams ignored because they did not come from the configured peer. */
  get rejectedDatagrams(): number {
    return this.rejectedCount
  }

  get isOpen(): boolean {
    return this.open
  }

  /** Subscribe to inbound datagrams. Returns an unsubscribe function. */
  subscribe(handler: BondedLegBytesHandler): () => void {
    this.handlers.add(handler)
    return () => {
      this.handlers.delete(handler)
    }
  }

  /** Alias for `subscribe()`; inbound datagrams are also emitted as `'bytes'`. */
  onBytes(handler: BondedLegBytesHandler): () => void {
    return this.subscribe(handler)
  }

  /** Overrides the far endpoint, for example after NAT rebinding. */
  setPeer(address: string, port: number): void {
    if (port <= 0 || port > 65535) throw new RangeError(`Expected 1..65535, got ${port}`)
    this.peerAddressValue = address
    this.peerPortValue = port
  }

  async send(bytes: Uint8Array): Promise<boolean> {
    if (!this.open) return false
    const peer = this.peerAddressValue
    const port = this.peerPortValue
    if (peer === null || port === null) return false
    return new Promise<boolean>((resolve) => {
      try {
        this.socket.send(bytes, port, peer, (error) => {
          if (error) {
            resolve(false)
            return
          }
          this.datagramsSentCount++
          this.bytesSentCount += bytes.length
          resolve(true)
        })
      } catch {
        // A closed/unroutable socket is a failed send; BondedUplink fails over.
        resolve(false)
      }
    })
  }

  async close(): Promise<void> {
    if (!this.open) return
    this.open = false
    this.handlers.clear()
    try {
      this.socket.close()
    } catch {
      // Already closed.
    }
  }

  private handleMessage(msg: Buffer, rinfo: { address: string; port: number }): void {
    if (!this.open) return
    const peer = this.peerAddressValue
    const port = this.peerPortValue
    if (peer !== null && port !== null) {
      if (rinfo.port !== port || rinfo.address !== peer) {
        this.rejectedCount++
        return
      }
    } else if (this.learnPeer) {
      this.peerAddressValue = rinfo.address
      this.peerPortValue = rinfo.port
    } else {
      this.rejectedCount++
      return
    }
    this.datagramsReceivedCount++
    this.bytesReceivedCount += msg.length
    const copy = Uint8Array.from(msg)
    for (const handler of [...this.handlers]) {
      handler(copy)
    }
    this.emit('bytes', copy)
  }
}
