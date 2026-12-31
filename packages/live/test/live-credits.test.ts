import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  applyPackGrant,
  consumeCredit,
  isPackOrderPayload,
  packGrantFromPayload
} from '../server/utils/live-credits.ts'

describe('fan credits helpers', () => {
  it('applies pack grants to existing balances', () => {
    assert.equal(applyPackGrant(0, 5), 5)
    assert.equal(applyPackGrant(5, 10), 15)
    assert.equal(applyPackGrant(3, 0), 3)
    assert.equal(applyPackGrant(3, -2), 3)
    assert.equal(applyPackGrant(-4, 5), 5)
  })

  it('consumes one credit only when balance is positive', () => {
    assert.equal(consumeCredit(1), 0)
    assert.equal(consumeCredit(5), 4)
    assert.equal(consumeCredit(0), null)
    assert.equal(consumeCredit(-1), null)
    assert.equal(consumeCredit(Number.NaN), null)
  })

  it('detects pack order payloads from packId + quantity', () => {
    assert.deepEqual(packGrantFromPayload({ packId: 'pack-5', quantity: 5 }), { packId: 'pack-5', quantity: 5 })
    assert.deepEqual(packGrantFromPayload({ packId: 'pack-10', quantity: 10, label: '10 sends' }), { packId: 'pack-10', quantity: 10 })
    assert.equal(packGrantFromPayload({ effectId: 'confetti' }), null)
    assert.equal(packGrantFromPayload({ packId: '', quantity: 5 }), null)
    assert.equal(packGrantFromPayload({ packId: 'pack-5', quantity: 0 }), null)
    assert.equal(packGrantFromPayload({ packId: 'pack-5', quantity: 1.5 }), null)
    assert.equal(packGrantFromPayload(null), null)
    assert.equal(isPackOrderPayload({ packId: 'pack-5', quantity: 5 }), true)
    assert.equal(isPackOrderPayload({ effectId: 'sparkles' }), false)
  })
})
