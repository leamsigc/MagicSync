/**
 * Fan-page settings (stored as JSON in `live_fan_pages.settings`).
 *
 * Pure normalization/validation so the public page, the settings API and
 * order pricing all read the same shape. No payments are configured by
 * these defaults — prices are only *displayed* until Stripe capture is
 * wired per order (see live-orders.service).
 */

export type FanEffectKind = 'sound' | 'overlay'

export const FAN_EFFECT_KINDS = ['sound', 'overlay'] as const

export interface FanEffect {
  id: string
  /** Effect title shown on the fan page and order buttons. */
  label: string
  /** Short description of what the effect does. */
  description: string
  priceCents: number
  /** `sound` plays an audio clip; `overlay` renders a visual effect. */
  kind: FanEffectKind
  /** Preview image: an asset-library / uploaded asset URL or an https image. */
  imageUrl: string | null
  /** Preview video hosted externally (YouTube/Vimeo/CDN URL). */
  videoUrl: string | null
  /** Sound clip for `sound` effects: uploaded asset path or http(s) URL. */
  audioUrl: string | null
}

export interface FanPack {
  id: string
  label: string
  quantity: number
  priceCents: number
}

export interface FanMediaSettings {
  priceCents: number
  /** Seconds of media a single order may carry. */
  seconds: number
  moderated: boolean
}

export interface FanSubscriberTier {
  id: string
  name: string
  /** Monthly allowance per order kind, keyed by kind (`tip`/`effect`/`media`/`spin`). */
  allowances: Record<string, number>
}

export interface FanLocation {
  lat: number
  lng: number
  /** Human-readable place name shown on the live map, e.g. "Berlin, DE". */
  label: string
}

export interface FanPageSettings {
  currency: string
  tipAmounts: number[]
  effects: FanEffect[]
  /** Bundles of effect sends viewers can buy (empty disables packs). */
  effectPacks: FanPack[]
  media: FanMediaSettings
  subscriberTiers: FanSubscriberTier[]
  message: string
  /** Rich markdown body edited with the Nuxt UI editor (text + images). */
  content: string
  accent: string
  font: string
  /** Optional stream location for the public live map; null = not on the map. */
  location: FanLocation | null
}

/** Maximum length of the fan-page markdown body. */
export const FAN_CONTENT_MAX = 20000

export const FAN_ORDER_KINDS = ['tip', 'effect', 'media', 'spin'] as const
export type FanOrderKind = typeof FAN_ORDER_KINDS[number]

export function isFanOrderKind(value: unknown): value is FanOrderKind {
  return typeof value === 'string' && (FAN_ORDER_KINDS as readonly string[]).includes(value)
}

export function defaultFanSettings(): FanPageSettings {
  return {
    currency: 'USD',
    tipAmounts: [100, 500, 1000, 2500],
    effects: [
      { id: 'sparkles', label: 'Sparkles', description: '', priceCents: 200, kind: 'overlay', imageUrl: null, videoUrl: null, audioUrl: null },
      { id: 'confetti', label: 'Confetti', description: '', priceCents: 500, kind: 'overlay', imageUrl: null, videoUrl: null, audioUrl: null }
    ],
    effectPacks: [
      { id: 'pack-5', label: '5 sends', quantity: 5, priceCents: 500 },
      { id: 'pack-10', label: '10 sends', quantity: 10, priceCents: 500 }
    ],
    media: { priceCents: 1000, seconds: 30, moderated: true },
    subscriberTiers: [
      { id: 'supporter', name: 'Supporter', allowances: { tip: 20, effect: 10, media: 2, spin: 5 } },
      { id: 'superfan', name: 'Superfan', allowances: { tip: 100, effect: 50, media: 10, spin: 25 } }
    ],
    message: 'Thanks for watching!',
    content: '',
    accent: '#f59e0b',
    font: 'Inter',
    location: null
  }
}

export function isValidHandle(handle: string): boolean {
  return /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(handle) || /^[a-z0-9]{2,40}$/.test(handle)
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function positiveInt(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isInteger(n) && n > 0 ? n : fallback
}

function nonNegativeInt(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isInteger(n) && n >= 0 ? n : fallback
}

function stringField(value: unknown, fallback: string, max = 500): string {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : fallback
}

/** Uploaded asset / preview URLs: allow site paths (`/...`) or absolute http(s) URLs. */
function previewAssetUrl(value: unknown): string | null {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!raw || raw.length > 2000) return null
  if (/^https?:\/\/[^\s]+$/i.test(raw)) return raw
  if (/^\/(?!\/)[^\s]*$/.test(raw)) return raw
  return null
}

function effectKind(value: unknown): FanEffectKind {
  return value === 'sound' || value === 'overlay' ? value : 'overlay'
}

function normalizePacks(value: unknown): FanPack[] {
  if (!Array.isArray(value)) return defaultFanSettings().effectPacks
  const packs: FanPack[] = []
  for (const entry of value) {
    const p = asRecord(entry)
    const id = stringField(p.id, '', 64)
    if (!id) continue
    const quantityRaw = typeof p.quantity === 'number' ? p.quantity : Number(p.quantity)
    if (!Number.isInteger(quantityRaw) || quantityRaw < 1 || quantityRaw > 100) continue
    const priceCents = positiveInt(p.priceCents, 0)
    if (priceCents <= 0) continue
    const label = typeof p.label === 'string' && p.label.trim()
      ? p.label.trim().slice(0, 60)
      : `${quantityRaw} sends`
    packs.push({ id, label, quantity: quantityRaw, priceCents })
  }
  return packs
}

/** Video preview must be hosted elsewhere: absolute http(s) URL only. */
function previewVideoUrl(value: unknown): string | null {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!raw || raw.length > 2000) return null
  return /^https?:\/\/[^\s]+$/i.test(raw) ? raw : null
}

/** Sanitize arbitrary input into a complete, safe FanPageSettings. */
export function normalizeFanSettings(input: unknown): FanPageSettings {
  const base = defaultFanSettings()
  const raw = asRecord(input)
  if (Object.keys(raw).length === 0) return base

  const currencyRaw = stringField(raw.currency, base.currency, 3).toUpperCase()
  const tipAmounts = Array.isArray(raw.tipAmounts)
    ? [...new Set(raw.tipAmounts.map(v => positiveInt(v, 0)).filter(v => v > 0))].sort((a, b) => a - b)
    : base.tipAmounts

  const effects = Array.isArray(raw.effects)
    ? raw.effects
      .map((entry): FanEffect | null => {
        const e = asRecord(entry)
        const id = stringField(e.id, '', 64)
        if (!id) return null
        return {
          id,
          label: stringField(e.label, id, 80),
          description: typeof e.description === 'string' ? e.description.trim().slice(0, 500) : '',
          priceCents: positiveInt(e.priceCents, 0),
          kind: effectKind(e.kind),
          imageUrl: previewAssetUrl(e.imageUrl ?? e.image),
          videoUrl: previewVideoUrl(e.videoUrl ?? e.video),
          audioUrl: previewAssetUrl(e.audioUrl ?? e.audio)
        }
      })
      .filter((e): e is FanEffect => e !== null && e.priceCents > 0)
    : base.effects

  const effectPacks = normalizePacks(raw.effectPacks)

  const mediaRaw = asRecord(raw.media)
  const subscriberTiers = Array.isArray(raw.subscriberTiers)
    ? raw.subscriberTiers
      .map((entry): FanSubscriberTier | null => {
        const tier = asRecord(entry)
        const id = stringField(tier.id, '', 64)
        if (!id) return null
        const allowances: Record<string, number> = {}
        for (const kind of FAN_ORDER_KINDS) {
          const limit = nonNegativeInt(asRecord(tier.allowances)[kind], -1)
          if (limit >= 0) allowances[kind] = limit
        }
        return { id, name: stringField(tier.name, id, 80), allowances }
      })
      .filter((t): t is FanSubscriberTier => t !== null)
    : base.subscriberTiers

  const accent = typeof raw.accent === 'string' && /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(raw.accent)
    ? raw.accent
    : base.accent

  const locationRaw = asRecord(raw.location)
  const locationLat = typeof locationRaw.lat === 'number' ? locationRaw.lat : Number(locationRaw.lat)
  const locationLng = typeof locationRaw.lng === 'number' ? locationRaw.lng : Number(locationRaw.lng)
  const location: FanLocation | null = Number.isFinite(locationLat) && Number.isFinite(locationLng)
    && locationLat >= -90 && locationLat <= 90 && locationLng >= -180 && locationLng <= 180
    ? { lat: locationLat, lng: locationLng, label: stringField(locationRaw.label, '', 80) }
    : null

  return {
    currency: /^[A-Z]{3}$/.test(currencyRaw) ? currencyRaw : base.currency,
    tipAmounts: tipAmounts.length ? tipAmounts : base.tipAmounts,
    effects,
    effectPacks,
    media: {
      priceCents: positiveInt(mediaRaw.priceCents, base.media.priceCents),
      seconds: positiveInt(mediaRaw.seconds, base.media.seconds),
      moderated: typeof mediaRaw.moderated === 'boolean' ? mediaRaw.moderated : base.media.moderated
    },
    subscriberTiers,
    message: stringField(raw.message, base.message, 500),
    content: typeof raw.content === 'string'
      ? raw.content.slice(0, FAN_CONTENT_MAX).trim()
      : base.content,
    accent,
    font: stringField(raw.font, base.font, 60),
    location
  }
}

export function parseFanSettings(stored: string | null | undefined): FanPageSettings {
  if (!stored) return defaultFanSettings()
  try {
    return normalizeFanSettings(JSON.parse(stored))
  } catch {
    return defaultFanSettings()
  }
}

export function serializeFanSettings(settings: FanPageSettings): string {
  return JSON.stringify(normalizeFanSettings(settings))
}

export function findEffect(settings: FanPageSettings, effectId: string): FanEffect | undefined {
  return settings.effects.find(e => e.id === effectId)
}

export function findPack(settings: FanPageSettings, packId: string): FanPack | undefined {
  return settings.effectPacks.find(p => p.id === packId)
}

export function currentMonthKey(now: Date = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`
}
