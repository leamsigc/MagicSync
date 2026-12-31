/**
 * Fan-page money helpers.
 *
 * The stored/API unit stays integer cents (Stripe and the order pipeline use
 * minor units), but the owner forms and public page show and accept dollars.
 */

/** Format integer cents as a dollar amount, e.g. 500 -> "$5", 250 -> "$2.50". */
export function formatMoney(cents: number, currency = 'USD'): string {
  const amount = (Number.isFinite(cents) ? cents : 0) / 100
  const text = Number.isInteger(amount) ? String(amount) : amount.toFixed(2)
  const code = currency.toUpperCase()
  if (code === 'USD') return `$${text}`
  if (code === 'EUR') return `€${text}`
  if (code === 'GBP') return `£${text}`
  return `${text} ${code}`
}

/** Format cents for an editable dollar input: 250 -> "2.50", 500 -> "5". */
export function centsToDollarInput(cents: number): string {
  const amount = (Number.isFinite(cents) ? cents : 0) / 100
  return Number.isInteger(amount) ? String(amount) : amount.toFixed(2)
}

/** Parse a single dollar input (number or string) into integer cents. */
export function dollarsToCents(value: number | string): number {
  const amount = typeof value === 'number' ? value : Number(String(value).replace(/[$,\s]/g, ''))
  if (!Number.isFinite(amount) || amount <= 0) return 0
  return Math.round(amount * 100)
}

/** Parse the comma-separated dollar tip list into sorted unique cents. */
export function parseDollarAmounts(text: string): number[] {
  const cents = String(text)
    .split(',')
    .map(part => dollarsToCents(part.trim()))
    .filter(value => value > 0)
  return [...new Set(cents)].sort((a, b) => a - b)
}

/** Whole-dollar tip amounts for the editable input, e.g. [100,500] -> "1, 5". */
export function tipAmountsToDollarInput(amounts: number[]): string {
  return amounts
    .filter(value => Number.isFinite(value) && value > 0)
    .map(value => centsToDollarInput(value))
    .join(', ')
}

/** Short human duration for "live since" labels. */
export function liveSinceLabel(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

/** True when a preview video URL is a direct video file that can play inline. */
export function isDirectVideoUrl(url: string | null | undefined): boolean {
  if (!url) return false
  try {
    const path = new URL(url, 'https://local.invalid').pathname.toLowerCase()
    return /\.(mp4|webm|m4v|mov|ogv)$/.test(path)
  }
  catch {
    return false
  }
}

/** Human label for a livestream platform id. */
export function platformLabel(platform: string | null | undefined): string {
  switch ((platform ?? '').toLowerCase()) {
    case 'facebook':
      return 'Facebook'
    case 'youtube':
      return 'YouTube'
    case 'twitch':
      return 'Twitch'
    case 'kick':
      return 'Kick'
    case 'tiktok':
      return 'TikTok'
    case 'instagram':
      return 'Instagram'
    case 'custom':
      return 'Custom RTMP'
    default:
      return platform ? platform.charAt(0).toUpperCase() + platform.slice(1) : 'Live'
  }
}

/** Short calendar date for a stream start/end timestamp. */
export function formatStreamDate(value: string | null | undefined): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' })
}

/** Date + time label, e.g. "Jan 2, 2027 · 19:30". */
export function formatStreamDateTime(value: string | null | undefined): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const day = date.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' })
  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return `${day} · ${time}`
}

/** True when an audio URL is a direct audio file that can play inline. */
export function isDirectAudioUrl(url: string | null | undefined): boolean {
  if (!url) return false
  try {
    const path = new URL(url, 'https://local.invalid').pathname.toLowerCase()
    return /\.(mp3|wav|ogg|oga|m4a|aac|flac|opus)$/.test(path)
  }
  catch {
    return false
  }
}

/** True when a value is a valid http(s) URL. */
export function isHttpUrl(value: string | null | undefined): boolean {
  if (!value) return false
  try {
    const parsed = new URL(value.trim())
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  }
  catch {
    return false
  }
}

/**
 * Extract a YouTube video id from a watch, youtu.be, shorts or embed link.
 * Returns null when the pasted text is not a YouTube video link.
 */
export function youtubeVideoId(value: string | null | undefined): string | null {
  const raw = (value ?? '').trim()
  if (!raw) return null
  try {
    const parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase()
    const validId = (id: string | null | undefined): string | null =>
      id && /^[A-Za-z0-9_-]{1,32}$/.test(id) ? id : null
    if (host === 'youtu.be') {
      return validId(parsed.pathname.split('/').filter(Boolean)[0])
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
      if (parsed.pathname === '/watch') {
        return validId(parsed.searchParams.get('v'))
      }
      const parts = parsed.pathname.split('/').filter(Boolean)
      if (['shorts', 'embed', 'live', 'v'].includes(parts[0] ?? '')) {
        return validId(parts[1])
      }
    }
  }
  catch {
    return null
  }
  return null
}

/** URL for a YouTube poster image from a video id. */
export function youtubeThumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
}
