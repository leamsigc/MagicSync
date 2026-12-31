import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildTipEvent,
  canRemoteRole,
  canonicalizeRemoteOp,
  clampPreviewWidth,
  computeHandshakeProof,
  hashStreamerKey,
  shouldSendPreview,
  verifyHandshakeProof
} from '../server/utils/live-remote-protocol.ts'

describe('handshake proof', () => {
  it('round-trips and rejects wrong keys', () => {
    const proof = computeHandshakeProof('key-123', 'challenge', 'salt')
    assert.equal(verifyHandshakeProof('key-123', 'challenge', 'salt', proof), true)
    assert.equal(verifyHandshakeProof('other', 'challenge', 'salt', proof), false)
    assert.equal(verifyHandshakeProof('key-123', 'challenge', 'salt', 'deadbeef'), false)
  })

  it('hashes keys deterministically', () => {
    assert.equal(hashStreamerKey('abc'), hashStreamerKey('abc'))
    assert.notEqual(hashStreamerKey('abc'), hashStreamerKey('abd'))
  })
})

describe('preview throttling', () => {
  it('clamps width to 640 and enforces 2 fps', () => {
    assert.equal(clampPreviewWidth(1280), 640)
    assert.equal(clampPreviewWidth(320), 320)
    assert.equal(shouldSendPreview(null, 1000), true)
    assert.equal(shouldSendPreview(1000, 1200), false)
    assert.equal(shouldSendPreview(1000, 1500), true)
  })
})

describe('roles and aliases', () => {
  it('viewers are read-only, producers unrestricted', () => {
    assert.equal(canRemoteRole('viewer', 'state.get'), true)
    assert.equal(canRemoteRole('viewer', 'score.adjust'), false)
    assert.equal(canRemoteRole('producer', 'score.adjust'), true)
    assert.equal(canRemoteRole('viewer', 'unknown.op'), false)
  })

  it('canonicalizes friendly aliases', () => {
    assert.equal(canonicalizeRemoteOp('club.create'), 'team.create')
    assert.equal(canonicalizeRemoteOp('clock.resume'), 'clock.start')
    assert.equal(canonicalizeRemoteOp('state.get'), 'state.get')
  })
})

describe('tip event', () => {
  it('builds the wire shape the app decodes', () => {
    const event = buildTipEvent({ effectId: 'confetti', message: 'hi', amountMinor: 500, currency: 'USD', viewerHandle: 'u1', kind: 'effect', orderId: 'o1' })
    assert.deepEqual(event, {
      kind: 'event',
      type: 'tip',
      data: { effectId: 'confetti', message: 'hi', amountMinor: 500, currency: 'USD', viewerHandle: 'u1', kind: 'effect', orderId: 'o1' }
    })
  })

  it('retains extended media/effect fields when present and omits absent ones', () => {
    const media = buildTipEvent({
      effectId: 'media',
      kind: 'media',
      orderId: 'o2',
      mediaUrl: 'https://example.com/clip.mp4',
      mediaType: 'youtube',
      thumbnailUrl: 'https://i.ytimg.com/vi/abc123/hqdefault.jpg',
      seconds: 20,
      startSeconds: 5
    })
    assert.deepEqual(media, {
      kind: 'event',
      type: 'tip',
      data: {
        effectId: 'media',
        kind: 'media',
        orderId: 'o2',
        mediaUrl: 'https://example.com/clip.mp4',
        mediaType: 'youtube',
        thumbnailUrl: 'https://i.ytimg.com/vi/abc123/hqdefault.jpg',
        seconds: 20,
        startSeconds: 5
      }
    })

    const effect = buildTipEvent({
      effectId: 'airhorn',
      kind: 'effect',
      effectKind: 'sound',
      audioUrl: 'https://cdn.example.com/airhorn.mp3',
      quantity: 2
    })
    assert.deepEqual(effect, {
      kind: 'event',
      type: 'tip',
      data: {
        effectId: 'airhorn',
        kind: 'effect',
        effectKind: 'sound',
        audioUrl: 'https://cdn.example.com/airhorn.mp3',
        quantity: 2
      }
    })
  })
})
