/**
 * Pure helpers for saving and showing live-broadcast archive links.
 *
 * A session keeps a snapshot of where it was broadcast from (fan-page
 * location or app metadata) and each destination stores the platform's watch
 * URL (live page) plus the recording URL (VOD) once the stream ends. The
 * public archive reads those links so anyone can open the stream or replay.
 */
export function facebookWatchUrl(liveVideoId: string): string {
  return `https://www.facebook.com/watch/?v=${encodeURIComponent(liveVideoId)}`
}

export function youtubeWatchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`
}

export function twitchChannelUrl(login: string | null | undefined): string | null {
  const raw = (login ?? '').trim().replace(/^@/, '')
  if (!raw) return null
  const slug = /^[A-Za-z0-9_]{2,30}$/.test(raw) ? raw.toLowerCase() : null
  return slug ? `https://www.twitch.tv/${slug}` : null
}

export interface StreamLocation {
  lat: number
  lng: number
  label: string
}

/** Accept only http(s) URLs of a sane length; returns null otherwise. */
export function normalizePublicUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 2000) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    return parsed.toString()
  }
  catch {
    return null
  }
}

export function kickChannelUrl(name: string | null | undefined): string | null {
  const clean = (name ?? '').trim().replace(/^@/, '')
  if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]{1,39}$/.test(clean)) return null
  return `https://kick.com/${clean.toLowerCase()}`
}

export function tiktokProfileUrl(name: string | null | undefined): string | null {
  const clean = (name ?? '').trim().replace(/^@/, '')
  if (!/^[A-Za-z0-9_.]{2,24}$/.test(clean)) return null
  return `https://www.tiktok.com/@${clean}`
}

export function instagramProfileUrl(name: string | null | undefined): string | null {
  const clean = (name ?? '').trim().replace(/^@/, '')
  if (!/^[A-Za-z0-9_.]{1,30}$/.test(clean)) return null
  return `https://www.instagram.com/${clean}/`
}

/**
 * Public URL to watch the stream on its platform. Facebook/YouTube use the
 * platform live object id; Twitch/Kick/TikTok/Instagram use the channel
 * handle; custom RTMP has no public URL unless the operator supplies one.
 */
export function platformWatchUrl(
  platform: string,
  input: { liveVideoId?: string | null, accountName?: string | null, channelLogin?: string | null }
): string | null {
  switch (platform) {
    case 'facebook':
      return input.liveVideoId ? facebookWatchUrl(input.liveVideoId) : null
    case 'youtube':
      return input.liveVideoId ? youtubeWatchUrl(input.liveVideoId) : null
    case 'twitch':
      return twitchChannelUrl(input.channelLogin) ?? twitchChannelUrl(input.accountName)
    case 'kick':
      return kickChannelUrl(input.accountName)
    case 'tiktok':
      return tiktokProfileUrl(input.accountName)
    case 'instagram':
      return instagramProfileUrl(input.accountName)
    default:
      return null
  }
}

function parseLat(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) && n >= -90 && n <= 90 ? n : null
}

function parseLng(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) && n >= -180 && n <= 180 ? n : null
}

function parseLabel(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, 120) : ''
}

/** Normalize a `{ lat, lng, label }` object into a valid location or null. */
export function parseStreamLocation(value: unknown): StreamLocation | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const lat = parseLat(record.lat ?? record.latitude)
  const lng = parseLng(record.lng ?? record.lon ?? record.longitude)
  if (lat === null || lng === null) return null
  return { lat, lng, label: parseLabel(record.label ?? record.locationLabel ?? record.place ?? record.name) }
}

/**
 * Reads a location passed by the app in session metadata:
 * `{ location: { lat, lng, label } }` or top-level `{ lat, lng, label }`.
 * Metadata may arrive as JSON string or object.
 */
export function locationFromMetadata(metadata: unknown): StreamLocation | null {
  let raw = metadata
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw)
    }
    catch {
      return null
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const record = raw as Record<string, unknown>
  return parseStreamLocation(record.location) ?? parseStreamLocation(record)
}

/** Description persisted on a session from the request body or metadata. */
export function descriptionFromInput(input: {
  description?: unknown
  metadata?: unknown
}): string | null {
  if (typeof input.description === 'string' && input.description.trim()) {
    return input.description.trim().slice(0, 5000)
  }
  let meta = input.metadata
  if (typeof meta === 'string') {
    try {
      meta = JSON.parse(meta)
    }
    catch {
      return null
    }
  }
  if (meta && typeof meta === 'object' && !Array.isArray(meta)) {
    const value = (meta as Record<string, unknown>).description
    if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 5000)
  }
  return null
}
