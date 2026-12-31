/**
 * Shared public livestream page types and small helpers.
 *
 * Used by the fan profile (`/f/[handle]`), the tip / effect / media page
 * (`/f/[handle]/tip`) and the owner fan-page studio. Keeps the public API
 * shapes in one place so all three screens agree.
 */
import { platformLabel } from '~/utils/live-format'

export type FanEffectKind = 'sound' | 'overlay'

export interface FanEffect {
  id: string
  label: string
  description?: string
  priceCents: number
  imageUrl?: string | null
  videoUrl?: string | null
  kind?: FanEffectKind
  audioUrl?: string | null
}

export interface FanEffectPack {
  id: string
  label?: string
  quantity: number
  priceCents: number
}

export interface FanMediaSettings {
  priceCents: number
  seconds: number
  moderated: boolean
}

export interface FanLocation {
  lat: number
  lng: number
  label: string
}

export interface FanSettings {
  currency: string
  tipAmounts: number[]
  effects: FanEffect[]
  effectPacks?: FanEffectPack[]
  media: FanMediaSettings
  subscriberTiers?: Array<{ id: string, name: string, allowances: Record<string, number> }>
  message: string
  content: string
  accent: string
  font?: string
  location?: FanLocation | null
}

export interface FanPage {
  id: string
  businessId: string
  handle: string
  enabled: boolean
  settings: FanSettings
}

export interface PublicStreamDestination {
  id: string
  platform: string
  accountName?: string | null
  title?: string | null
  description?: string | null
  watchUrl: string | null
  recordingUrl: string | null
  thumbnailUrl?: string | null
}

export interface PublicStream {
  id: string
  handle: string
  title: string
  description: string | null
  status?: 'live' | 'ended'
  live: boolean
  platform: string | null
  watchUrl: string | null
  recordingUrl: string | null
  thumbnailUrl: string | null
  location: FanLocation | null
  startedAt: string | null
  endedAt?: string | null
  fanPagePath: string
  destinations: PublicStreamDestination[]
}

export interface PublicSocialLink {
  platform: string
  label: string
  accountName: string
  url: string
}

export interface StreamLink {
  href: string
  label: string
  kind: 'live' | 'recording' | 'watch'
}

/** Public links for one archived stream: live page, recording and per-platform URLs. */
export function buildStreamLinks(stream: PublicStream): StreamLink[] {
  const links: StreamLink[] = []
  const seen = new Set<string>()
  const add = (href: string | null | undefined, label: string, kind: StreamLink['kind']) => {
    if (!href || seen.has(href)) return
    seen.add(href)
    links.push({ href, label, kind })
  }
  const destinations = stream.destinations ?? []
  if (stream.live) {
    add(stream.watchUrl, `Watch live on ${platformLabel(stream.platform)}`, 'live')
    for (const destination of destinations) {
      if (destination.watchUrl) add(destination.watchUrl, `Watch live on ${platformLabel(destination.platform)}`, 'live')
    }
    return links.slice(0, 6)
  }
  if (stream.recordingUrl) {
    add(stream.recordingUrl, `Watch recording on ${platformLabel(stream.platform)}`, 'recording')
  }
  for (const destination of destinations) {
    if (destination.recordingUrl) {
      add(destination.recordingUrl, `Recording on ${platformLabel(destination.platform)}`, 'recording')
    }
    else if (destination.watchUrl) {
      add(destination.watchUrl, `Open on ${platformLabel(destination.platform)}`, 'watch')
    }
  }
  if (stream.watchUrl) add(stream.watchUrl, `Open livestream on ${platformLabel(stream.platform)}`, 'watch')
  return links.slice(0, 6)
}

export interface SocialBrand {
  label: string
  background: string
  foreground: string
  icon: string
}

/** Recognizable color + icon for a connected social platform. */
export function socialBrand(platform: string | null | undefined): SocialBrand {
  switch ((platform ?? '').toLowerCase()) {
    case 'twitch':
      return { label: 'Twitch', background: '#9146FF', foreground: '#ffffff', icon: 'i-simple-icons-twitch' }
    case 'youtube':
      return { label: 'YouTube', background: '#FF0000', foreground: '#ffffff', icon: 'i-simple-icons-youtube' }
    case 'facebook':
      return { label: 'Facebook', background: '#1877F2', foreground: '#ffffff', icon: 'i-simple-icons-facebook' }
    case 'kick':
      return { label: 'Kick', background: '#53FC18', foreground: '#0b0b0b', icon: 'i-simple-icons-kick' }
    case 'tiktok':
      return { label: 'TikTok', background: '#111111', foreground: '#ffffff', icon: 'i-simple-icons-tiktok' }
    case 'instagram':
      return {
        label: 'Instagram',
        background: 'linear-gradient(45deg, #f09433 0%, #e6683c 25%, #dc2743 50%, #cc2366 75%, #bc1888 100%)',
        foreground: '#ffffff',
        icon: 'i-simple-icons-instagram',
      }
    case 'x':
    case 'twitter':
      return { label: 'X', background: '#111111', foreground: '#ffffff', icon: 'i-simple-icons-x' }
    default:
      return {
        label: platformLabel(platform),
        background: '#334155',
        foreground: '#ffffff',
        icon: 'i-lucide-link',
      }
  }
}

/** Friendly label for an effect kind. */
export function effectKindLabel(kind: string | null | undefined): 'Sound effect' | 'Overlay effect' {
  return kind === 'sound' ? 'Sound effect' : 'Overlay effect'
}

/** Extract a readable message from a `$fetch`/Nuxt error without leaking jargon. */
export function describeApiError(err: unknown, fallback: string): string {
  const error = err as {
    data?: { message?: string, statusMessage?: string, statusCode?: number }
    statusCode?: number
    status?: number
    statusMessage?: string
    message?: string
    response?: { status?: number }
  } | null
  const status = error?.statusCode ?? error?.status ?? error?.response?.status ?? error?.data?.statusCode
  const detail = [error?.data?.message, error?.data?.statusMessage, error?.statusMessage, error?.message]
    .find(value => typeof value === 'string' && value.trim().length > 0)
    ?.trim()
  if (status === 401 || status === 403) return 'Please sign in to continue.'
  if (status === 503) {
    const clean = detail && !/^\[(POST|GET|PUT|DELETE)\]/i.test(detail) ? detail : ''
    return clean
      ? `Payments are not set up yet, so nothing was charged. ${clean}`
      : 'Payments are not set up yet, so nothing was charged. Ask the streamer to finish connecting payments.'
  }
  if (detail) return detail
  return fallback
}
