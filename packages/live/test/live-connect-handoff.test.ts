import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  generateHandoffId,
  generateState,
  HANDOFF_TTL_MS,
  isHandoffExpired,
  isValidStateHex,
  statesMatch
} from '../server/utils/live-connect-handoff.ts'

const HEX_64 = /^[0-9a-f]{64}$/

describe('handoff id / state generation', () => {
  it('generates 256-bit hex ids and states', () => {
    for (let i = 0; i < 20; i++) {
      assert.match(generateHandoffId(), HEX_64)
      assert.match(generateState(), HEX_64)
    }
  })

  it('generates unique values', () => {
    const ids = new Set(Array.from({ length: 200 }, () => generateHandoffId()))
    const states = new Set(Array.from({ length: 200 }, () => generateState()))
    assert.equal(ids.size, 200)
    assert.equal(states.size, 200)
  })

  it('validates 32-byte hex states only', () => {
    assert.equal(isValidStateHex(generateState()), true)
    assert.equal(isValidStateHex('a'.repeat(64)), true)
    assert.equal(isValidStateHex('a'.repeat(63)), false)
    assert.equal(isValidStateHex('a'.repeat(65)), false)
    assert.equal(isValidStateHex('g'.repeat(64)), false)
    assert.equal(isValidStateHex('A'.repeat(64)), false)
    assert.equal(isValidStateHex(''), false)
    assert.equal(isValidStateHex(undefined), false)
    assert.equal(isValidStateHex(42), false)
  })
})

describe('handoff expiry', () => {
  it('is a 5-minute TTL', () => {
    assert.equal(HANDOFF_TTL_MS, 5 * 60 * 1000)
  })

  it('accepts future expiries and rejects past ones', () => {
    const now = new Date('2026-12-31T12:00:00.000Z')
    assert.equal(isHandoffExpired(new Date(now.getTime() + 1000), now), false)
    assert.equal(isHandoffExpired(new Date(now.getTime() - 1000), now), true)
  })

  it('treats the expiry boundary itself as expired', () => {
    const now = new Date('2026-12-31T12:00:00.000Z')
    assert.equal(isHandoffExpired(now, now), true)
    assert.equal(isHandoffExpired(new Date(now.getTime() + 1), now), false)
  })
})

describe('state matching', () => {
  it('accepts only an exact match', () => {
    const state = generateState()
    assert.equal(statesMatch(state, state), true)
    const flipped = (state[0] === 'a' ? 'b' : 'a') + state.slice(1)
    assert.equal(statesMatch(state, flipped), false)
  })

  it('rejects different lengths and empty values', () => {
    const state = generateState()
    assert.equal(statesMatch(state, state.slice(0, -1)), false)
    assert.equal(statesMatch(state, state + '00'), false)
    assert.equal(statesMatch('', state), false)
    assert.equal(statesMatch(state, ''), false)
    assert.equal(statesMatch('', ''), false)
  })
})

describe('redeem decision (helpers the service composes)', () => {
  // Mirrors liveConnectService.redeemHandoff's gates, in order: expiry,
  // then state. A state mismatch must not count as expired, and an
  // expired handoff must be rejected even with the right state.
  function canRedeem(expectedState: string, expiresAt: Date, providedState: string, now: Date): boolean {
    if (isHandoffExpired(expiresAt, now)) return false
    return statesMatch(expectedState, providedState)
  }

  it('rejects expired handoffs even with the correct state', () => {
    const now = new Date('2026-12-31T12:00:00.000Z')
    const state = generateState()
    assert.equal(canRedeem(state, new Date(now.getTime() - 1), state, now), false)
    assert.equal(canRedeem(state, now, state, now), false)
  })

  it('rejects wrong state on a live handoff', () => {
    const now = new Date('2026-12-31T12:00:00.000Z')
    assert.equal(canRedeem(generateState(), new Date(now.getTime() + HANDOFF_TTL_MS), generateState(), now), false)
  })

  it('accepts a live handoff with the exact state', () => {
    const now = new Date('2026-12-31T12:00:00.000Z')
    const state = generateState()
    assert.equal(canRedeem(state, new Date(now.getTime() + HANDOFF_TTL_MS), state, now), true)
  })
})
