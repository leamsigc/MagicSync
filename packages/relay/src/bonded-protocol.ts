/**
 * Wire format for the bonded gateway uplink.
 *
 * Ported from `lib/core/networking/bonded_protocol.dart` in MagicSync-live.
 * Every packet is a fixed 28-byte little-endian header followed by an opaque
 * payload. The same envelope carries data chunks, XOR parity, acknowledgements
 * and retransmit requests over any leg.
 *
 * ```text
 * offset size field
 * 0      1    magic (0xB0)
 * 1      1    version (1)
 * 2      1    kind (0 data, 1 parity, 2 ack, 3 nack)
 * 3      1    flags (bit 0: retransmit)
 * 4      4    epoch (uint32, wraps)
 * 8      4    seq (uint32) — data chunk id, parity group start, ack/nack target
 * 12     8    timestampUs (uint64, sender clock)
 * 20     2    payloadLength (uint16)
 * 22     2    groupSize (uint16) — members in a parity packet, else 0
 * 24     4    crc32 (uint32) over bytes 4..23 plus the payload
 * 28     n    payload
 * ```
 *
 * Data payloads are application bytes. A parity payload starts with
 * `groupSize` 18-byte member records
 * `[seq uint32][length uint16][timestampUs uint64][crc32 uint32]`, followed by
 * the XOR of every member payload zero-padded to the group's longest member.
 */

export type BondPacketKind = 'data' | 'parity' | 'ack' | 'nack'

export const BOND_PACKET_KINDS: readonly BondPacketKind[] = [
  'data',
  'parity',
  'ack',
  'nack',
]

const KIND_TO_INDEX: Record<BondPacketKind, number> = {
  data: 0,
  parity: 1,
  ack: 2,
  nack: 3,
}

const INDEX_TO_KIND: readonly BondPacketKind[] = BOND_PACKET_KINDS

export const BOND_MAGIC = 0xB0
export const BOND_VERSION = 1
export const BOND_HEADER_SIZE = 28
export const BOND_PARITY_MEMBER_SIZE = 18

export interface BondPacketOptions {
  kind: BondPacketKind
  epoch: number
  seq: number
  timestampUs: number
  payload: Uint8Array
  groupSize?: number
  retransmit?: boolean
}

export class BondPacket {
  readonly kind: BondPacketKind
  readonly epoch: number
  readonly seq: number
  readonly timestampUs: number
  readonly payload: Uint8Array
  readonly groupSize: number
  readonly retransmit: boolean

  constructor(options: BondPacketOptions) {
    this.kind = options.kind
    this.epoch = options.epoch >>> 0
    this.seq = options.seq >>> 0
    this.timestampUs = options.timestampUs
    // Copy so callers mutating their buffer afterwards cannot rewrite a
    // packet that is already queued for the wire / retransmit history.
    this.payload = Uint8Array.from(options.payload)
    this.groupSize = options.groupSize ?? 0
    this.retransmit = options.retransmit ?? false
  }

  encode(): Uint8Array {
    if (this.payload.length > 0xFFFF) {
      throw new RangeError(
        `A bonded packet payload must fit in a uint16, got ${this.payload.length}.`,
      )
    }
    const out = new Uint8Array(BOND_HEADER_SIZE + this.payload.length)
    const view = new DataView(out.buffer, out.byteOffset, out.byteLength)
    out[0] = BOND_MAGIC
    out[1] = BOND_VERSION
    out[2] = KIND_TO_INDEX[this.kind]
    out[3] = this.retransmit ? 1 : 0
    view.setUint32(4, this.epoch >>> 0, true)
    view.setUint32(8, this.seq >>> 0, true)
    view.setBigUint64(12, BigInt.asUintN(64, BigInt(Math.trunc(this.timestampUs))), true)
    view.setUint16(20, this.payload.length, true)
    view.setUint16(22, this.groupSize & 0xFFFF, true)
    out.set(this.payload, BOND_HEADER_SIZE)
    const crc = bondCrc32Parts([
      out.subarray(4, 24),
      this.payload,
    ])
    view.setUint32(24, crc >>> 0, true)
    return out
  }

  /**
   * Strictly decodes one packet.
   *
   * Returns null for a short buffer, a bad magic/version/kind, a length that
   * disagrees with the header, or a CRC mismatch. Callers count the rejection
   * and keep the stream alive instead of letting one corrupt frame poison the
   * reassembly buffer.
   */
  static tryDecode(bytes: Uint8Array): BondPacket | null {
    if (bytes.length < BOND_HEADER_SIZE) return null
    if (bytes[0] !== BOND_MAGIC || bytes[1] !== BOND_VERSION) return null
    const kindIndex = bytes[2]
    if (kindIndex >= INDEX_TO_KIND.length) return null
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const payloadLength = view.getUint16(20, true)
    if (bytes.length !== BOND_HEADER_SIZE + payloadLength) return null
    const payload = bytes.subarray(BOND_HEADER_SIZE)
    const expected = view.getUint32(24, true)
    const actual = bondCrc32Parts([bytes.subarray(4, 24), payload])
    if (expected !== actual) return null
    return new BondPacket({
      kind: INDEX_TO_KIND[kindIndex],
      epoch: view.getUint32(4, true),
      seq: view.getUint32(8, true),
      timestampUs: Number(view.getBigUint64(12, true)),
      payload,
      groupSize: view.getUint16(22, true),
      retransmit: (bytes[3] & 1) !== 0,
    })
  }
}

/** Backwards-friendly aliases matching the Dart constant names. */
export const BondPacketMagic = BOND_MAGIC
export const BondPacketVersion = BOND_VERSION
export const BondPacketHeaderSize = BOND_HEADER_SIZE
export const BondPacketParityMemberSize = BOND_PARITY_MEMBER_SIZE

/** CRC-32 (IEEE 802.3, reflected polynomial 0xEDB88320). */
export function bondCrc32(bytes: Uint8Array): number {
  return bondCrc32Parts([bytes])
}

/** CRC over several slices without copying them into one buffer. */
export function bondCrc32Parts(parts: Iterable<Uint8Array>): number {
  let crc = 0xFFFFFFFF
  for (const part of parts) {
    crc = crcUpdate(crc, part)
  }
  return (crc ^ 0xFFFFFFFF) >>> 0
}

function crcUpdate(seed: number, bytes: Uint8Array): number {
  let crc = seed >>> 0
  for (const byte of bytes) {
    crc = CRC_TABLE[(crc ^ byte) & 0xFF] ^ (crc >>> 8)
  }
  return crc >>> 0
}

const CRC_TABLE: number[] = Array.from({ length: 256 }, (_, n) => {
  let value = n
  for (let bit = 0; bit < 8; bit++) {
    value = (value & 1) !== 0 ? 0xEDB88320 ^ (value >>> 1) : value >>> 1
  }
  return value >>> 0
})
