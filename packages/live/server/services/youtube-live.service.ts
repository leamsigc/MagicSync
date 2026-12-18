const YT_API = 'https://www.googleapis.com/youtube/v3'

export interface YouTubeLiveVideoResult {
  liveVideoId: string
  streamKey: string
  /** RTMPS ingestion base URL. */
  rtmpUrl: string
  /** Full RTMPS URL including the stream key. */
  secureRtmpUrl: string
}

export interface YouTubeComment {
  externalId: string
  authorId: string | null
  authorName: string | null
  message: string
  createdAt: Date | null
}

interface YTErrorPayload {
  error?: { message?: string; errors?: Array<{ reason?: string; message?: string }> }
}

const liveChatIdCache = new Map<string, string>()

function authHeaders(accessToken: string): Record<string, string> {
  return {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json'
  }
}

function ytErrorMessage(payload: YTErrorPayload, fallback: string): string {
  return payload.error?.errors?.[0]?.message || payload.error?.message || fallback
}

async function ytFetch<T>(url: string, init: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(20_000) })
  } catch (error) {
    throw createError({
      statusCode: 502,
      statusMessage: `YouTube API request failed: ${error instanceof Error ? error.message : String(error)}`
    })
  }
  const payload = await response.json().catch(() => ({})) as T & YTErrorPayload
  if (!response.ok || (payload as YTErrorPayload).error) {
    throw createError({ statusCode: 502, statusMessage: ytErrorMessage(payload as YTErrorPayload, `YouTube API request failed: ${response.status}`) })
  }
  return payload
}

async function createBroadcast(input: { accessToken: string; title: string; description?: string }): Promise<string> {
  const body = {
    snippet: { title: input.title, description: input.description ?? '', scheduledStartTime: new Date().toISOString() },
    status: { privacyStatus: 'public', selfDeclaredMadeForKids: false },
    contentDetails: { enableAutoStart: true, enableAutoStop: true }
  }
  const payload = await ytFetch<{ id?: string }>(`${YT_API}/liveBroadcasts?part=snippet,status,contentDetails`, {
    method: 'POST',
    headers: authHeaders(input.accessToken),
    body: JSON.stringify(body)
  })
  if (!payload.id) throw createError({ statusCode: 502, statusMessage: 'YouTube did not return a broadcast id' })
  return payload.id
}

async function createStream(input: { accessToken: string; title: string }): Promise<{ streamId: string; ingestionAddress: string; streamName: string }> {
  const body = {
    snippet: { title: input.title },
    cdn: { frameRate: 'variable', ingestionType: 'rtmp', resolution: 'variable' }
  }
  const payload = await ytFetch<{ id?: string; cdn?: { ingestionInfo?: { ingestionAddress?: string; streamName?: string } } }>(
    `${YT_API}/liveStreams?part=snippet,cdn,contentDetails`,
    { method: 'POST', headers: authHeaders(input.accessToken), body: JSON.stringify(body) }
  )
  const ingestionAddress = payload.cdn?.ingestionInfo?.ingestionAddress ?? ''
  const streamName = payload.cdn?.ingestionInfo?.streamName ?? ''
  if (!payload.id || !ingestionAddress || !streamName) {
    throw createError({ statusCode: 502, statusMessage: 'YouTube did not return stream ingestion coordinates' })
  }
  return { streamId: payload.id, ingestionAddress, streamName }
}

async function bindBroadcast(accessToken: string, broadcastId: string, streamId: string): Promise<void> {
  await ytFetch(`${YT_API}/liveBroadcasts/bind?id=${encodeURIComponent(broadcastId)}&part=id,contentDetails&streamId=${encodeURIComponent(streamId)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` }
  })
}

export async function createYouTubeLiveVideo(input: {
  accessToken: string
  title: string
  description?: string
}): Promise<YouTubeLiveVideoResult> {
  const broadcastId = await createBroadcast(input)
  const stream = await createStream({ accessToken: input.accessToken, title: input.title })
  await bindBroadcast(input.accessToken, broadcastId, stream.streamId)
  return {
    liveVideoId: broadcastId,
    streamKey: stream.streamName,
    rtmpUrl: stream.ingestionAddress,
    secureRtmpUrl: `${stream.ingestionAddress}/${stream.streamName}`
  }
}

async function resolveLiveChatId(accessToken: string, broadcastId: string): Promise<string | null> {
  const cached = liveChatIdCache.get(broadcastId)
  if (cached) return cached
  const payload = await ytFetch<{ items?: Array<{ snippet?: { liveChatId?: string } }> }>(
    `${YT_API}/liveBroadcasts?part=snippet&id=${encodeURIComponent(broadcastId)}`,
    { method: 'GET', headers: { Authorization: `Bearer ${accessToken}` } }
  )
  const liveChatId = payload.items?.[0]?.snippet?.liveChatId ?? ''
  if (!liveChatId) return null
  liveChatIdCache.set(broadcastId, liveChatId)
  return liveChatId
}

function toYouTubeComment(item: { id?: string; snippet?: { displayMessage?: string; publishedAt?: string }; authorDetails?: { channelId?: string; displayName?: string } }): YouTubeComment | null {
  if (!item.id) return null
  return {
    externalId: item.id,
    authorId: item.authorDetails?.channelId ?? null,
    authorName: item.authorDetails?.displayName ?? null,
    message: item.snippet?.displayMessage ?? '',
    createdAt: item.snippet?.publishedAt ? new Date(item.snippet.publishedAt) : null
  }
}

export async function fetchYouTubeLiveComments(input: {
  accessToken: string
  liveVideoId: string
  pageToken?: string | null
  limit?: number
}): Promise<{ comments: YouTubeComment[]; nextPageToken: string | null }> {
  const liveChatId = await resolveLiveChatId(input.accessToken, input.liveVideoId)
  if (!liveChatId) return { comments: [], nextPageToken: null }

  const params = new URLSearchParams({
    liveChatId,
    part: 'snippet,authorDetails',
    maxResults: String(Math.min(Math.max(input.limit ?? 100, 1), 200))
  })
  if (input.pageToken) params.set('pageToken', input.pageToken)

  const payload = await ytFetch<{ items?: Array<{ id?: string; snippet?: { displayMessage?: string; publishedAt?: string }; authorDetails?: { channelId?: string; displayName?: string } }>; nextPageToken?: string }>(
    `${YT_API}/liveChat/messages?${params.toString()}`,
    { method: 'GET', headers: { Authorization: `Bearer ${input.accessToken}` } }
  )

  const comments = (payload.items ?? [])
    .map(toYouTubeComment)
    .filter((comment): comment is YouTubeComment => comment !== null)
  return { comments, nextPageToken: payload.nextPageToken ?? null }
}

export function clearYouTubeLiveChatCache(liveVideoId: string): void {
  liveChatIdCache.delete(liveVideoId)
}
