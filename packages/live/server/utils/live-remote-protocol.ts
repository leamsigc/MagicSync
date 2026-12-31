import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

/**
 * Pure helpers for the cloud remote-control protocol
 * (`WS /api/v1/live/remote/app`). Mirrors
 * `lib/core/networking/cloud_remote_protocol.dart` in the MagicSync Live
 * app: the server sends `hello {challenge, salt}`, the app answers
 * `identify` with an HMAC-SHA256 proof over `salt:challenge` keyed by the
 * dedicated streamer key. The raw key is never stored (only its SHA-256
 * hash) and never sent on the wire after the initial `?key=` dial-out.
 *
 * Kept dependency-free (node:crypto only) so it can be unit-tested with
 * `node --test` without Nitro auto-imports.
 */

export function hashStreamerKey(streamerKey: string): string {
  return createHash('sha256').update(streamerKey, 'utf8').digest('hex')
}

export function computeHandshakeProof(streamerKey: string, challenge: string, salt: string): string {
  return createHmac('sha256', streamerKey).update(`${salt}:${challenge}`, 'utf8').digest('hex')
}

export function verifyHandshakeProof(streamerKey: string, challenge: string, salt: string, proof: string): boolean {
  const expected = Buffer.from(computeHandshakeProof(streamerKey, challenge, salt), 'utf8')
  const actual = Buffer.from(proof, 'utf8')
  if (expected.length !== actual.length) return false
  return timingSafeEqual(expected, actual)
}

export function randomHex(bytes: number): string {
  return randomBytes(bytes).toString('hex')
}

/** Preview frames: at most 2 fps, at most 640 px wide (app throttle). */
export const REMOTE_PREVIEW_MAX_INTERVAL_MS = 500
export const REMOTE_PREVIEW_MAX_WIDTH = 640

export function clampPreviewWidth(width: number): number {
  return width > REMOTE_PREVIEW_MAX_WIDTH ? REMOTE_PREVIEW_MAX_WIDTH : width
}

export function shouldSendPreview(lastSentAt: number | null, now: number): boolean {
  return lastSentAt === null || now - lastSentAt >= REMOTE_PREVIEW_MAX_INTERVAL_MS
}

export type RemoteRole = 'producer' | 'viewer'

/** Friendly aliases — the same map as `actionAliases` in the app's ActionRegistry. */
export const remoteActionAliases: Record<string, string> = {
  'club.create': 'team.create',
  'clubs.create': 'team.create',
  'teams.create': 'team.create',
  'team.add': 'team.create',
  'club.list': 'team.list',
  'clubs.list': 'team.list',
  'teams.list': 'team.list',
  'match.create': 'session.create',
  'game.create': 'session.create',
  'match.new': 'session.create',
  'game.new': 'session.create',
  'session.new': 'session.create',
  'score.add': 'score.adjust',
  'score.point': 'score.adjust',
  'clock.resume': 'clock.start',
  'clock.stop': 'clock.pause',
  'camera.switch': 'camera.set',
  'graphics.overlay.hide': 'graphics.overlay.clear'
}

export function canonicalizeRemoteOp(op: string): string {
  return remoteActionAliases[op] ?? op
}

export interface RemoteAction {
  name: string
  /** Read-only actions are the only ones a Viewer may issue. */
  readOnly: boolean
  description: string
}

/**
 * The ops the web remote UI offers. The relay forwards any canonical op to
 * the app, which resolves it through its own ActionRegistry and enforces
 * its own role sets; this list only gates what the *browser* may ask for.
 * Unknown ops are producer-only: the app is the authority on air.
 */
export const REMOTE_ACTIONS: RemoteAction[] = [
  { name: 'state.get', readOnly: true, description: 'Read current production state' },
  { name: 'preview.request', readOnly: true, description: 'Request a preview frame' },
  { name: 'team.list', readOnly: true, description: 'List teams' },
  { name: 'session.create', readOnly: false, description: 'Create a session' },
  { name: 'session.start', readOnly: false, description: 'Start the session' },
  { name: 'session.end', readOnly: false, description: 'End the session' },
  { name: 'score.adjust', readOnly: false, description: 'Adjust the score' },
  { name: 'clock.start', readOnly: false, description: 'Start the clock' },
  { name: 'clock.pause', readOnly: false, description: 'Pause the clock' },
  { name: 'camera.set', readOnly: false, description: 'Switch camera' },
  { name: 'graphics.overlay.show', readOnly: false, description: 'Show a graphics overlay' },
  { name: 'graphics.overlay.clear', readOnly: false, description: 'Clear graphics overlays' },
  { name: 'chat.send', readOnly: false, description: 'Send a chat message' },
  { name: 'tip.show', readOnly: false, description: 'Show a tip overlay' }
]

export function remoteActionForOp(op: string): RemoteAction | undefined {
  const canonical = canonicalizeRemoteOp(op)
  return REMOTE_ACTIONS.find(action => action.name === canonical)
}

/**
 * Browser-side role gate. Producer may issue every op; Viewer may only
 * issue read-only ops (state/preview/list). The app re-checks roles
 * against its StudioControlRole sets before executing anything.
 */
export function canRemoteRole(role: RemoteRole, op: string): boolean {
  if (role === 'producer') return true
  const action = remoteActionForOp(op)
  return action?.readOnly === true
}

export interface TipEventData {
  effectId: string
  message?: string
  amountMinor?: number
  currency?: string
  viewerHandle?: string
  kind?: string
  orderId?: string
  mediaUrl?: string
  mediaType?: string
  thumbnailUrl?: string
  seconds?: number
  startSeconds?: number
  effectKind?: string
  audioUrl?: string
  quantity?: number
}

/** Build the `event`/`tip` wire message the app decodes as a TipDelivery. */
export function buildTipEvent(data: TipEventData): Record<string, unknown> {
  return {
    kind: 'event',
    type: 'tip',
    data: {
      effectId: data.effectId,
      ...(data.message !== undefined ? { message: data.message } : {}),
      ...(data.amountMinor !== undefined ? { amountMinor: data.amountMinor } : {}),
      ...(data.currency !== undefined ? { currency: data.currency } : {}),
      ...(data.viewerHandle !== undefined ? { viewerHandle: data.viewerHandle } : {}),
      ...(data.kind !== undefined ? { kind: data.kind } : {}),
      ...(data.orderId !== undefined ? { orderId: data.orderId } : {}),
      ...(data.mediaUrl !== undefined ? { mediaUrl: data.mediaUrl } : {}),
      ...(data.mediaType !== undefined ? { mediaType: data.mediaType } : {}),
      ...(data.thumbnailUrl !== undefined ? { thumbnailUrl: data.thumbnailUrl } : {}),
      ...(data.seconds !== undefined ? { seconds: data.seconds } : {}),
      ...(data.startSeconds !== undefined ? { startSeconds: data.startSeconds } : {}),
      ...(data.effectKind !== undefined ? { effectKind: data.effectKind } : {}),
      ...(data.audioUrl !== undefined ? { audioUrl: data.audioUrl } : {}),
      ...(data.quantity !== undefined ? { quantity: data.quantity } : {})
    }
  }
}
