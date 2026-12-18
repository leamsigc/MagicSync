import { GRAPH_API_VERSION } from '#layers/BaseShared/shared/platformConstants'

const GRAPH_VERSION = process.env.MAGICSYNC_GRAPH_VERSION || GRAPH_API_VERSION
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

export function extractStreamKey(streamUrl: string): string {
  if (!streamUrl) return ''
  try {
    const parsed = new URL(streamUrl.replace(/^rtmps:/, 'https:'))
    const parts = parsed.pathname.split('/').filter(Boolean)
    return parts[parts.length - 1] ?? ''
  } catch {
    return ''
  }
}

function resolveSecureRtmpUrl(payload: { secure_stream_url?: string; stream_url?: string }): string {
  return payload.secure_stream_url ?? payload.stream_url ?? ''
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
    { method: 'POST', body, signal: AbortSignal.timeout(15_000) }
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

  const secure = resolveSecureRtmpUrl(payload)
  const streamKey = extractStreamKey(secure)
  if (!payload.id || !streamKey) {
    throw createError({
      statusCode: 502,
      statusMessage: 'Facebook did not return a live video id or stream key'
    })
  }

  return {
    liveVideoId: payload.id,
    streamKey,
    rtmpUrl: 'rtmps://live-api-s.facebook.com:443/rtmp/',
    secureRtmpUrl: secure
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
    `${GRAPH_BASE}/${GRAPH_VERSION}/${encodeURIComponent(input.liveVideoId)}/comments?${params.toString()}`,
    { signal: AbortSignal.timeout(15_000) }
  )
  const payload = await response.json().catch(() => ({})) as {
    data?: Array<{
      id: string
      message?: string
      from?: { id?: string; name?: string }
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
