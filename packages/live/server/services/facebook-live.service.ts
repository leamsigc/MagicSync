/**
 * Facebook Live helpers.
 *
 * Creating a live video on a Page returns the RTMPS stream URL (which embeds
 * the stream key) and the live video id used later to read the comments.
 * Docs: POST /{page-id}/live_videos and GET /{live-video-id}/comments.
 */
const GRAPH_VERSION = process.env.MAGICSYNC_GRAPH_VERSION || 'v25.0'
const GRAPH_BASE = 'https://graph.facebook.com'

export interface FacebookLiveVideoResult {
  liveVideoId: string
  streamKey: string
  /** Base RTMPS endpoint; the client appends the stream key. */
  rtmpUrl: string
  /** Full secure URL returned by Facebook (contains the key). */
  secureRtmpUrl: string
}

export interface FacebookComment {
  externalId: string
  authorId: string | null
  authorName: string | null
  message: string
  createdAt: Date | null
}

/**
 * Extract the stream key from a Facebook RTMPS stream URL.
 *
 * Graph returns two shapes:
 *  - `stream_url`: `rtmps://live-api-s.facebook.com:443/rtmp/FB-<id>-0-<token>`
 *    (the key is the last path segment — this is the format that works with
 *    the RTMPS publisher and the Live Producer UI).
 *  - `secure_stream_url`:
 *    `rtmps://live-api-s.facebook.com:443/rtmp/<video-id>?s_bl=1&...`
 *    (the path only carries the video id; the signed token lives in the query
 *    string, so the whole suffix after `/rtmp/` is the key).
 */
export function extractStreamKey(streamUrl: string): string {
  if (!streamUrl) return ''
  try {
    const parsed = new URL(streamUrl.replace(/^rtmps?:/, 'https:'))
    const marker = '/rtmp/'
    const at = parsed.pathname.indexOf(marker)
    if (at >= 0) {
      const suffix = parsed.pathname.slice(at + marker.length)
      return `${suffix}${parsed.search}`.replace(/^\/+|\/+$/g, '')
    }
    const parts = parsed.pathname.split('/').filter(Boolean)
    return `${parts[parts.length - 1] ?? ''}${parsed.search}`.replace(/^\/+|\/+$/g, '')
  } catch {
    return ''
  }
}

interface LiveVideoUrls {
  streamUrl?: string
  secureStreamUrl?: string
}

function pickStreamUrl(
  urls: LiveVideoUrls,
  liveVideoId: string
): { url: string, key: string } | null {
  for (const candidate of [urls.streamUrl, urls.secureStreamUrl]) {
    if (!candidate) continue
    const key = extractStreamKey(candidate)
    if (!key) continue
    // A bare live-video id is not a stream key; skip that shape.
    if (key === liveVideoId) continue
    return { url: candidate, key }
  }
  return null
}

async function fetchLiveVideoUrls(
  liveVideoId: string,
  accessToken: string
): Promise<LiveVideoUrls | null> {
  try {
    const params = new URLSearchParams({
      fields: 'stream_url,secure_stream_url',
      access_token: accessToken
    })
    const response = await fetch(
      `${GRAPH_BASE}/${GRAPH_VERSION}/${encodeURIComponent(liveVideoId)}?${params.toString()}`
    )
    const payload = await response.json().catch(() => ({})) as {
      stream_url?: string
      secure_stream_url?: string
      error?: { message?: string }
    }
    if (!response.ok || payload.error) return null
    return {
      streamUrl: payload.stream_url,
      secureStreamUrl: payload.secure_stream_url
    }
  }
  catch {
    return null
  }
}

export async function createFacebookLiveVideo(input: {
  accessToken: string
  pageId: string
  title: string
  description?: string
}): Promise<FacebookLiveVideoResult> {
  const body = new URLSearchParams({
    title: input.title,
    description: input.description ?? '',
    status: 'LIVE_NOW',
    access_token: input.accessToken
  })

  const response = await fetch(
    `${GRAPH_BASE}/${GRAPH_VERSION}/${encodeURIComponent(input.pageId)}/live_videos`,
    { method: 'POST', body }
  )
  const payload = await response.json().catch(() => ({})) as {
    id?: string
    secure_stream_url?: string
    stream_url?: string
    error?: { message?: string }
  }

  if (!response.ok || payload.error) {
    throw createError({
      statusCode: 502,
      statusMessage: `Facebook live video creation failed: ${payload.error?.message ?? response.status}`
    })
  }

  if (!payload.id) {
    throw createError({
      statusCode: 502,
      statusMessage: 'Facebook did not return a live video id or stream key'
    })
  }

  // Facebook's POST /live_videos response carries *signed* URLs shaped
  // `rtmps://.../rtmp/<video-id>?s_bl=...` for both fields. Publishing with
  // only the path segment (the video id) is rejected with "Unexpected end of
  // stream". The playable `stream_url` (`rtmps://.../rtmp/FB-<id>-0-<token>`)
  // is returned by a GET on the live video, so read it back and prefer that.
  let chosen = pickStreamUrl(
    {
      streamUrl: payload.stream_url,
      secureStreamUrl: payload.secure_stream_url
    },
    payload.id
  )
  if (!chosen || chosen.key.includes('?')) {
    const fetched = await fetchLiveVideoUrls(payload.id, input.accessToken)
    const fromGet = fetched ? pickStreamUrl(fetched, payload.id) : null
    if (fromGet) chosen = fromGet
  }

  if (!chosen) {
    throw createError({
      statusCode: 502,
      statusMessage: 'Facebook did not return a live video id or stream key'
    })
  }

  return {
    liveVideoId: payload.id,
    streamKey: chosen.key,
    rtmpUrl: 'rtmps://live-api-s.facebook.com:443/rtmp/',
    secureRtmpUrl: chosen.url
  }
}

/**
 * Explicitly ends a Page live video.
 *
 * Closing the RTMP connection does not reliably end the Facebook live video
 * right away; `end_live_video=true` marks it ended immediately so it does not
 * linger as live/upcoming on the Page.
 * Docs: POST /{live-video-id}?end_live_video=true
 */
export async function endFacebookLiveVideo(input: {
  accessToken: string
  liveVideoId: string
}): Promise<void> {
  const body = new URLSearchParams({
    end_live_video: 'true',
    access_token: input.accessToken
  })
  const response = await fetch(
    `${GRAPH_BASE}/${GRAPH_VERSION}/${encodeURIComponent(input.liveVideoId)}`,
    { method: 'POST', body }
  )
  const payload = await response.json().catch(() => ({})) as {
    success?: boolean
    error?: { message?: string }
  }
  if (!response.ok || payload.error) {
    throw new Error(
      `Facebook end live video failed: ${payload.error?.message ?? response.status}`
    )
  }
}

/** Public watch URL for a Facebook live video (works while live and as a replay). */
export function facebookWatchUrl(liveVideoId: string): string {
  return `https://www.facebook.com/watch/?v=${encodeURIComponent(liveVideoId)}`
}

/** Graph `permalink_url` is usually a site-relative path; make it absolute. */
export function normalizeFacebookPermalink(permalink: string | null | undefined): string | null {
  const value = (permalink ?? '').trim()
  if (!value) return null
  if (/^https?:\/\//i.test(value)) return value
  if (value.startsWith('/')) return `https://www.facebook.com${value}`
  return `https://www.facebook.com/${value}`
}

export interface FacebookLiveVideoDetails {
  liveVideoId: string
  /** Canonical permalink on Facebook (relative Graph value resolved). */
  permalinkUrl: string | null
  /** Best public URL to open the live stream / recording. */
  watchUrl: string
  /** Facebook `status.video_status`: live | processing | ready | error … */
  videoStatus: string | null
  title: string | null
  description: string | null
  thumbnailUrl: string | null
  lengthSeconds: number | null
}

/**
 * Reads the persisted link/metadata of a Facebook live video after it ends.
 * The live video becomes a normal page video that can be watched as a
 * recording; `permalink_url` is the canonical watch link. Best-effort: returns
 * null when the Graph request fails so ending a stream never breaks.
 */
export async function fetchFacebookLiveVideoDetails(input: {
  accessToken: string
  liveVideoId: string
}): Promise<FacebookLiveVideoDetails | null> {
  try {
    const params = new URLSearchParams({
      fields: 'id,title,description,permalink_url,status,picture,length',
      access_token: input.accessToken
    })
    const response = await fetch(
      `${GRAPH_BASE}/${GRAPH_VERSION}/${encodeURIComponent(input.liveVideoId)}?${params.toString()}`
    )
    const payload = await response.json().catch(() => ({})) as {
      id?: string
      title?: string
      description?: string
      permalink_url?: string
      status?: { video_status?: string }
      picture?: string
      length?: number
      error?: { message?: string }
    }
    if (!response.ok || payload.error) return null
    const id = payload.id ?? input.liveVideoId
    const permalinkUrl = normalizeFacebookPermalink(payload.permalink_url)
    return {
      liveVideoId: id,
      permalinkUrl,
      watchUrl: permalinkUrl ?? facebookWatchUrl(id),
      videoStatus: payload.status?.video_status ?? null,
      title: payload.title ?? null,
      description: payload.description ?? null,
      thumbnailUrl: payload.picture ?? null,
      lengthSeconds: typeof payload.length === 'number' ? payload.length : null
    }
  }
  catch {
    return null
  }
}

export async function fetchFacebookLiveComments(input: {
  accessToken: string
  liveVideoId: string
  since?: string | null
  limit?: number
}): Promise<FacebookComment[]> {
  const params = new URLSearchParams({
    fields: 'id,message,from,created_time',
    order: 'reverse_chronological',
    live_filter: 'no_filter',
    limit: String(input.limit ?? 100),
    access_token: input.accessToken
  })
  if (input.since) params.set('since', input.since)

  const response = await fetch(
    `${GRAPH_BASE}/${GRAPH_VERSION}/${encodeURIComponent(input.liveVideoId)}/comments?${params.toString()}`
  )
  const payload = await response.json().catch(() => ({})) as {
    data?: Array<{
      id: string
      message?: string
      from?: { id?: string, name?: string }
      created_time?: string
    }>
    error?: { message?: string }
  }

  if (!response.ok || payload.error) {
    throw new Error(payload.error?.message ?? `Facebook comments request failed: ${response.status}`)
  }

  return (payload.data ?? []).map(comment => ({
    externalId: comment.id,
    authorId: comment.from?.id ?? null,
    authorName: comment.from?.name ?? null,
    message: comment.message ?? '',
    createdAt: comment.created_time ? new Date(comment.created_time) : null
  }))
}
