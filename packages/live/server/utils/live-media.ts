/**
 * Pure validation/normalization for fan media orders.
 *
 * Supports three media types: YouTube links, uploaded/external images and
 * text messages. No Nitro imports so it can be unit-tested with `node --test`.
 */

export type FanMediaType = 'youtube' | 'image' | 'message'

export interface FanMediaPayload {
  mediaType: FanMediaType
  mediaUrl?: string
  thumbnailUrl?: string
  mediaTitle?: string
  startSeconds?: number
  durationSeconds?: number
  seconds?: number
  message?: string
}

export interface NormalizeFanMediaOptions {
  /** Fan page handle: restricts uploaded paths to this page's media route. */
  handle?: string
  /** Origin used to turn site-relative uploaded paths into absolute http(s) URLs. */
  baseUrl?: string
  /** Upper bound for `seconds` (fan-page media.seconds setting). */
  maxSeconds?: number
}

function fail(message: string): never {
  const error = new Error(message) as Error & { statusCode: number }
  error.statusCode = 400
  throw error
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

const HTTP_URL = /^https?:\/\/[^\s]+$/i
const SITE_PATH = /^\/(?!\/)[^\s]*$/
const UPLOADED_MEDIA_PATH = /^\/api\/v1\/live\/fan\/([a-z0-9-]+)\/media\/([A-Za-z0-9-]+\.[a-z0-9]{2,5})$/
const YOUTUBE_ID = /^[A-Za-z0-9_-]{1,32}$/

function isHttpUrl(value: string): boolean {
  return HTTP_URL.test(value)
}

function normalizedHandle(handle?: string): string | null {
  if (typeof handle !== 'string') return null
  const clean = handle.trim().toLowerCase()
  return /^[a-z0-9-]+$/.test(clean) ? clean : null
}

/** Same-origin uploaded fan-media path (`/api/v1/live/fan/{handle}/media/{file}`). */
export function isUploadedFanMediaPath(value: string, handle?: string): boolean {
  const match = UPLOADED_MEDIA_PATH.exec(value)
  if (!match) return false
  const expected = normalizedHandle(handle)
  return expected === null || match[1] === expected
}

/**
 * Parse a YouTube video id from watch, youtu.be and shorts URLs. Accepts
 * http(s) URLs (bare `youtube.com/...` gets an implicit https scheme);
 * rejects other hosts and non-http protocols.
 */
export function parseYouTubeId(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const raw = input.trim()
  if (!raw || raw.length > 2000) return null

  let candidate = raw
  if (!/^[A-Za-z][A-Za-z0-9+.-]*:/.test(candidate)) {
    if (candidate.startsWith('//')) return null
    candidate = `https://${candidate}`
  }

  let parsed: URL
  try {
    parsed = new URL(candidate)
  } catch {
    return null
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null

  const host = parsed.hostname.toLowerCase().replace(/^(?:www\.|m\.|music\.)/, '')
  let id: string | null = null

  if (host === 'youtu.be') {
    id = parsed.pathname.split('/').filter(Boolean)[0] ?? null
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const parts = parsed.pathname.split('/').filter(Boolean)
    if (parts.length === 0 || parts[0] === 'watch') {
      id = parsed.searchParams.get('v')
    } else if (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live' || parts[0] === 'v') {
      id = parts[1] ?? null
    }
  }

  if (!id || !YOUTUBE_ID.test(id)) return null
  return id
}

export function youtubeThumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
}

export function youtubeCanonicalUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`
}

function trimUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const raw = value.trim()
  if (!raw || raw.length > 2000) return null
  return raw
}

/** Optional thumbnail: http(s) or safe site-relative path; unsafe values are dropped. */
function safeThumbnailUrl(value: unknown): string | null {
  const raw = trimUrl(value)
  if (!raw) return null
  if (isHttpUrl(raw)) return raw
  if (SITE_PATH.test(raw)) return raw
  return null
}

function absoluteFromBase(value: string, baseUrl?: string): string {
  if (isHttpUrl(value)) return value
  if (!baseUrl) return value
  try {
    const base = new URL(baseUrl)
    if (base.protocol !== 'http:' && base.protocol !== 'https:') return value
    return new URL(value, base).toString()
  } catch {
    return value
  }
}

function optionalNumber(value: unknown, field: string): number | undefined {
  if (value === undefined || value === null || value === '') return undefined
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n) || n < 0) fail(`${field} must be a non-negative number`)
  return n
}

function optionalText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, max) : undefined
}

/**
 * Validate and normalize the media fields of a fan media order. Throws an
 * Error with `statusCode: 400` (and `message`) when the input is invalid.
 */
export function normalizeFanMediaInput(input: unknown, options: NormalizeFanMediaOptions = {}): FanMediaPayload {
  const raw = asRecord(input)
  const rawUrl = typeof raw.mediaUrl === 'string' ? raw.mediaUrl.trim() : ''
  const rawMessage = typeof raw.message === 'string' ? raw.message.trim() : ''
  const declaredType = typeof raw.mediaType === 'string' ? raw.mediaType.trim().toLowerCase() : ''

  let mediaType: FanMediaType
  if (declaredType) {
    if (declaredType !== 'youtube' && declaredType !== 'image' && declaredType !== 'message') {
      fail('Invalid mediaType')
    }
    mediaType = declaredType
  } else if (rawUrl && parseYouTubeId(rawUrl)) {
    mediaType = 'youtube'
  } else if (rawUrl) {
    mediaType = 'image'
  } else if (rawMessage) {
    mediaType = 'message'
  } else {
    fail('mediaType, mediaUrl or message is required')
  }

  let message: string | undefined
  if (rawMessage) {
    if (rawMessage.length > 500) fail('Message may be at most 500 characters')
    message = rawMessage
  }
  if (mediaType === 'message' && !message) fail('Message is required')

  const mediaTitle = optionalText(raw.mediaTitle, 200)
  const startSeconds = optionalNumber(raw.startSeconds, 'startSeconds')
  const durationSeconds = optionalNumber(raw.durationSeconds, 'durationSeconds')
  const seconds = optionalNumber(raw.seconds, 'seconds')
  if (seconds !== undefined && options.maxSeconds !== undefined && seconds > options.maxSeconds) {
    fail(`Media may be at most ${options.maxSeconds}s`)
  }

  const handle = normalizedHandle(options.handle)
  const thumbnailRaw = safeThumbnailUrl(raw.thumbnailUrl)
  const thumbnailUrl = thumbnailRaw ? absoluteFromBase(thumbnailRaw, options.baseUrl) : undefined

  const payload: FanMediaPayload = { mediaType }

  if (mediaType === 'youtube') {
    const videoId = parseYouTubeId(rawUrl)
    if (!videoId) fail('A valid YouTube URL is required')
    payload.mediaUrl = youtubeCanonicalUrl(videoId)
    payload.thumbnailUrl = thumbnailUrl ?? youtubeThumbnailUrl(videoId)
  } else if (mediaType === 'image') {
    const candidate = trimUrl(rawUrl)
    if (!candidate) fail('mediaUrl is required')
    const allowed = isHttpUrl(candidate) || isUploadedFanMediaPath(candidate, handle ?? undefined)
    if (!allowed) fail('mediaUrl must be an http(s) URL or an uploaded media path')
    payload.mediaUrl = absoluteFromBase(candidate, options.baseUrl)
    if (thumbnailUrl) payload.thumbnailUrl = thumbnailUrl
  } else {
    if (rawUrl) {
      const candidate = trimUrl(rawUrl)
      if (!candidate) fail('Invalid mediaUrl')
      const allowed = isHttpUrl(candidate) || isUploadedFanMediaPath(candidate, handle ?? undefined)
      if (!allowed) fail('mediaUrl must be an http(s) URL or an uploaded media path')
      payload.mediaUrl = absoluteFromBase(candidate, options.baseUrl)
    }
    if (thumbnailUrl) payload.thumbnailUrl = thumbnailUrl
  }

  if (mediaTitle) payload.mediaTitle = mediaTitle
  if (startSeconds !== undefined) payload.startSeconds = startSeconds
  if (durationSeconds !== undefined) payload.durationSeconds = durationSeconds
  if (seconds !== undefined) payload.seconds = seconds
  if (message) payload.message = message

  return payload
}
