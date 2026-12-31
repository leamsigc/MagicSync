import { liveRemoteHub } from '#layers/BaseLive/server/services/live-remote-hub.service'
import { liveRemoteService } from '#layers/BaseLive/server/services/live-remote.service'
import {
  hashStreamerKey,
  randomHex,
  verifyHandshakeProof
} from '#layers/BaseLive/server/utils/live-remote-protocol'

/**
 * App dial-out WebSocket: `WS /api/v1/live/remote/app?key=<streamerKey>`.
 *
 * Handshake (mirrors `cloud_remote_protocol.dart` in the app):
 * server -> `hello {challenge, salt}`; app -> `identify {deviceId,
 * streamerId, proof}` where proof = HMAC-SHA256(rawKey, `salt:challenge`);
 * server -> `identified`. Only then does the peer join the hub and
 * receive `request` (control) and `event` (tip) messages.
 */
export default defineWebSocketHandler({
  async open(peer) {
    const url = new URL(peer.request.url)
    const rawKey = url.searchParams.get('key')
    const keyRow = rawKey ? await liveRemoteService.findByKeyHash(hashStreamerKey(rawKey)) : null
    peer.context.pending = keyRow
      ? { keyId: keyRow.id, businessId: keyRow.businessId, deviceId: keyRow.deviceId, challenge: randomHex(16), salt: randomHex(16) }
      : null
    peer.send(JSON.stringify({
      kind: 'hello',
      challenge: peer.context.pending?.challenge ?? '',
      salt: peer.context.pending?.salt ?? ''
    }))
  },

  async message(peer, message) {
    const data = message.json() as Record<string, unknown>
    if (data.kind === 'identify') {
      const pending = peer.context.pending as { keyId: string, businessId: string, deviceId: string, challenge: string, salt: string } | null
      if (!pending || typeof data.proof !== 'string') {
        peer.send(JSON.stringify({ kind: 'error', message: 'Invalid handshake' }))
        peer.close()
        return
      }
      const rawKey = await liveRemoteService.revealKey(pending.keyId)
      const ok = rawKey !== null && verifyHandshakeProof(rawKey, pending.challenge, pending.salt, data.proof)
      peer.context.pending = null
      if (!ok) {
        peer.send(JSON.stringify({ kind: 'error', message: 'Handshake proof failed' }))
        peer.close()
        return
      }
      peer.context.identified = { businessId: pending.businessId, deviceId: pending.deviceId }
      liveRemoteHub.registerDevice(pending.businessId, pending.deviceId, payload => peer.send(payload))
      await liveRemoteService.markUsed(pending.keyId)
      peer.send(JSON.stringify({ kind: 'identified', deviceId: pending.deviceId }))
      return
    }
    const identified = peer.context.identified as { businessId: string, deviceId: string } | undefined
    if (!identified) {
      peer.send(JSON.stringify({ kind: 'error', message: 'Identify first' }))
      return
    }
    const reply = liveRemoteHub.handleDeviceMessage(identified.businessId, identified.deviceId, data)
    if (reply) peer.send(JSON.stringify(reply))
  },

  close(peer) {
    const identified = peer.context.identified as { businessId: string, deviceId: string } | undefined
    if (identified) liveRemoteHub.unregisterDevice(identified.businessId, identified.deviceId)
  }
})
