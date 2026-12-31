import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  decodeAmf0,
  decodeAmf0All,
  ecmaArray,
  encodeAmf0,
  isEcmaArray,
  type Amf0Value,
} from '../src/amf0.ts'

function roundTrip(value: Amf0Value): Amf0Value {
  const { value: decoded, bytesRead } = decodeAmf0(encodeAmf0(value))
  assert.equal(bytesRead, encodeAmf0(value).length)
  return decoded
}

describe('AMF0', () => {
  it('round-trips numbers, booleans, strings, null and undefined', () => {
    assert.equal(roundTrip(42.5), 42.5)
    assert.equal(roundTrip(0), 0)
    assert.equal(roundTrip(-1.25), -1.25)
    assert.equal(roundTrip(true), true)
    assert.equal(roundTrip(false), false)
    assert.equal(roundTrip('hello'), 'hello')
    assert.equal(roundTrip(''), '')
    assert.equal(roundTrip(null), null)
    assert.equal(roundTrip(undefined), undefined)
  })

  it('distinguishes null from undefined on the wire', () => {
    assert.deepEqual(encodeAmf0(null), Buffer.from([5]))
    assert.deepEqual(encodeAmf0(undefined), Buffer.from([6]))
  })

  it('round-trips nested objects with the object-end marker', () => {
    const value = { a: 1, nested: { b: 'x', flag: true }, missing: null, undef: undefined }
    assert.deepEqual(roundTrip(value), value)
  })

  it('round-trips strict arrays', () => {
    assert.deepEqual(roundTrip([1, 'two', true, null, [3]]), [1, 'two', true, null, [3]])
    assert.deepEqual(roundTrip([]), [])
  })

  it('round-trips ECMA arrays', () => {
    const decoded = roundTrip(ecmaArray([['width', 640], ['height', 360]]))
    assert.ok(isEcmaArray(decoded))
    assert.deepEqual(decoded.entries, [['width', 640], ['height', 360]])
  })

  it('round-trips long strings (> 64KiB) via marker 12', () => {
    const long = 'x'.repeat(70_000)
    const encoded = encodeAmf0(long)
    assert.equal(encoded[0], 12)
    assert.equal(roundTrip(long), long)
  })

  it('decodes multiple concatenated values', () => {
    const buffer = Buffer.concat([encodeAmf0('connect'), encodeAmf0(1), encodeAmf0({ app: 'live' })])
    assert.deepEqual(decodeAmf0All(buffer), ['connect', 1, { app: 'live' }])
  })
})
