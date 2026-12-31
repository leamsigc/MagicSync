// AMF0 encoding/decoding for the value types RTMP commands need.
// Markers: number 0, boolean 1, string 2, object 3, null 5, undefined 6,
// ECMA array 8, strict array 10, long string 12. Object/ECMA entries are
// terminated by 0x00 0x00 0x09 (empty key + object-end marker).

export type Amf0Object = Record<string, Amf0Value>

export interface Amf0EcmaArray {
  __amf0_ecma_array__: true
  entries: Array<[string, Amf0Value]>
}

export type Amf0Value =
  | number
  | boolean
  | string
  | null
  | undefined
  | Amf0Object
  | Amf0EcmaArray
  | Amf0Value[]

export function ecmaArray(entries: Array<[string, Amf0Value]>): Amf0EcmaArray {
  return { __amf0_ecma_array__: true, entries }
}

export function isEcmaArray(value: unknown): value is Amf0EcmaArray {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as Amf0EcmaArray).__amf0_ecma_array__ === true &&
    Array.isArray((value as Amf0EcmaArray).entries)
  )
}

function encodeStringWithLength(bytes: Buffer, parts: Buffer[]): void {
  parts.push(bytes)
}

function encodeLengthPrefixedString(value: string, parts: Buffer[], long: boolean): void {
  const bytes = Buffer.from(value, 'utf8')
  if (long || bytes.length > 0xffff) {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(bytes.length, 0)
    parts.push(len)
  } else {
    const len = Buffer.alloc(2)
    len.writeUInt16BE(bytes.length, 0)
    parts.push(len)
  }
  encodeStringWithLength(bytes, parts)
}

function encodeKey(key: string, parts: Buffer[]): void {
  // Object keys are a 2-byte length + UTF-8 bytes, with no type byte.
  const bytes = Buffer.from(key, 'utf8')
  const len = Buffer.alloc(2)
  len.writeUInt16BE(bytes.length, 0)
  parts.push(len, bytes)
}

export function encodeAmf0(value: Amf0Value): Buffer {
  const parts: Buffer[] = []
  encodeValue(value, parts)
  return Buffer.concat(parts)
}

function encodeValue(value: Amf0Value, parts: Buffer[]): void {
  if (value === null) {
    parts.push(Buffer.from([5]))
    return
  }
  if (value === undefined) {
    parts.push(Buffer.from([6]))
    return
  }
  if (typeof value === 'number') {
    const buf = Buffer.alloc(9)
    buf.writeUInt8(0, 0)
    buf.writeDoubleBE(value, 1)
    parts.push(buf)
    return
  }
  if (typeof value === 'boolean') {
    parts.push(Buffer.from([1, value ? 1 : 0]))
    return
  }
  if (typeof value === 'string') {
    const bytes = Buffer.from(value, 'utf8')
    if (bytes.length > 0xffff) {
      parts.push(Buffer.from([12]))
      encodeLengthPrefixedString(value, parts, true)
    } else {
      parts.push(Buffer.from([2]))
      encodeLengthPrefixedString(value, parts, false)
    }
    return
  }
  if (isEcmaArray(value)) {
    const header = Buffer.alloc(5)
    header.writeUInt8(8, 0)
    header.writeUInt32BE(value.entries.length, 1)
    parts.push(header)
    for (const [key, entryValue] of value.entries) {
      encodeKey(key, parts)
      encodeValue(entryValue, parts)
    }
    parts.push(Buffer.from([0, 0, 9]))
    return
  }
  if (Array.isArray(value)) {
    const header = Buffer.alloc(5)
    header.writeUInt8(10, 0)
    header.writeUInt32BE(value.length, 1)
    parts.push(header)
    for (const item of value) encodeValue(item, parts)
    return
  }
  if (typeof value === 'object') {
    parts.push(Buffer.from([3]))
    for (const [key, entryValue] of Object.entries(value as Amf0Object)) {
      encodeKey(key, parts)
      encodeValue(entryValue, parts)
    }
    parts.push(Buffer.from([0, 0, 9]))
    return
  }
  throw new TypeError(`Unsupported AMF0 value: ${String(value)}`)
}

class Decoder {
  private offset = 0
  private readonly buffer: Buffer
  constructor(buffer: Buffer) {
    this.buffer = buffer
  }

  get bytesRead(): number {
    return this.offset
  }

  private need(count: number): void {
    if (this.offset + count > this.buffer.length) {
      throw new Error('Truncated AMF0 data')
    }
  }

  private readByte(): number {
    this.need(1)
    return this.buffer[this.offset++]
  }

  private readUInt16(): number {
    this.need(2)
    const value = this.buffer.readUInt16BE(this.offset)
    this.offset += 2
    return value
  }

  private readUInt32(): number {
    this.need(4)
    const value = this.buffer.readUInt32BE(this.offset)
    this.offset += 4
    return value
  }

  private readString(length: number): string {
    this.need(length)
    const value = this.buffer.toString('utf8', this.offset, this.offset + length)
    this.offset += length
    return value
  }

  private readLengthPrefixedString(long: boolean): string {
    const length = long ? this.readUInt32() : this.readUInt16()
    return this.readString(length)
  }

  private readKey(): string | null {
    // A 0x00 0x00 key is followed by the 0x09 object-end marker.
    const length = this.readUInt16()
    if (length === 0) {
      const marker = this.readByte()
      if (marker !== 9) throw new Error(`Expected AMF0 object-end marker, got ${marker}`)
      return null
    }
    return this.readString(length)
  }

  decode(): Amf0Value {
    const type = this.readByte()
    switch (type) {
      case 0: {
        this.need(8)
        const value = this.buffer.readDoubleBE(this.offset)
        this.offset += 8
        return value
      }
      case 1:
        return this.readByte() !== 0
      case 2:
        return this.readLengthPrefixedString(false)
      case 3: {
        const object: Amf0Object = {}
        for (;;) {
          const key = this.readKey()
          if (key === null) return object
          object[key] = this.decode()
        }
      }
      case 5:
        return null
      case 6:
        return undefined
      case 8: {
        const count = this.readUInt32()
        const entries: Array<[string, Amf0Value]> = []
        for (;;) {
          const key = this.readKey()
          if (key === null) break
          entries.push([key, this.decode()])
        }
        if (entries.length !== count) {
          // Tolerate count mismatches from some encoders; entries are authoritative.
        }
        return { __amf0_ecma_array__: true, entries }
      }
      case 10: {
        const count = this.readUInt32()
        const items: Amf0Value[] = []
        for (let i = 0; i < count; i++) items.push(this.decode())
        return items
      }
      case 12:
        return this.readLengthPrefixedString(true)
      default:
        throw new Error(`Unsupported AMF0 type marker: ${type}`)
    }
  }
}

export function decodeAmf0(buffer: Buffer, offset = 0): { value: Amf0Value; bytesRead: number } {
  if (offset < 0 || offset > buffer.length) throw new Error('Invalid AMF0 offset')
  const decoder = new Decoder(buffer.subarray(offset))
  const value = decoder.decode()
  return { value, bytesRead: decoder.bytesRead }
}

export function decodeAmf0All(buffer: Buffer): Amf0Value[] {
  const values: Amf0Value[] = []
  let offset = 0
  while (offset < buffer.length) {
    const { value, bytesRead } = decodeAmf0(buffer, offset)
    values.push(value)
    offset += bytesRead
  }
  return values
}
