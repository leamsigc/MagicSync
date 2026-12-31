import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { liveAuthContextFromApiKey } from '../server/utils/live-auth-context.ts'

describe('live API-key auth context', () => {
  it('acts as the business owner for org-scoped keys without a userId', () => {
    const context = liveAuthContextFromApiKey({
      userId: '',
      ownerUserId: 'owner-1',
      businessId: 'biz-1',
      orgId: 'org-1',
      keyId: 'key-1'
    })
    assert.equal(context.userId, 'owner-1')
    assert.equal(context.businessId, 'biz-1')
    assert.equal(context.orgId, 'org-1')
    assert.equal(context.keyId, 'key-1')
    assert.equal(context.via, 'api-key')
  })

  it('falls back to the key userId when no owner was resolved', () => {
    const context = liveAuthContextFromApiKey({
      userId: 'user-1',
      businessId: 'biz-1',
      orgId: 'org-1',
      keyId: 'key-1'
    })
    assert.equal(context.userId, 'user-1')
  })

  it('prefers ownerUserId over a stale userId', () => {
    const context = liveAuthContextFromApiKey({
      userId: 'someone-else',
      ownerUserId: 'owner-1',
      businessId: 'biz-1',
      orgId: 'org-1',
      keyId: 'key-1'
    })
    assert.equal(context.userId, 'owner-1')
  })

  it('never throws on empty ids', () => {
    const context = liveAuthContextFromApiKey({
      businessId: 'biz-1',
      orgId: 'org-1',
      keyId: 'key-1'
    })
    assert.equal(context.userId, '')
  })
})
