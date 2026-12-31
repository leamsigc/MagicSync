/**
 * YouTube Live helpers.
 *
 * Creating a live broadcast requires an RTMP liveStream, a liveBroadcast,
 * and binding the two together. The returned ingestionAddress is the base
 * RTMP URL; the app appends the streamName as the stream key.
 * Docs: POST /youtube/v3/liveStreams, POST /youtube/v3/liveBroadcasts,
 * POST /youtube/v3/liveBroadcasts/bind.
 */
const YOUTUBE_BASE = 'https://www.googleapis.com/youtube/v3'

export interface YouTubeLiveResult {
  liveVideoId: string
  rtmpUrl: string
  streamKey: string
}

async function youtubeRequest<T>(
  accessToken: string,
  path: string,
  body?: Record<string, unknown>
): Promise<T> {
  const response = await fetch(`${YOUTUBE_BASE}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: body ? JSON.stringify(body) : undefined
  })
  const payload = await response.json().catch(() => ({})) as {
    error?: { message?: string }
  } & T
  if (!response.ok) {
    throw new Error(
      `YouTube live creation failed: ${(payload as { error?: { message?: string } }).error?.message ?? response.status}`
    )
  }
  return payload
}

export async function createYouTubeLive(input: {
  accessToken: string
  title: string
  description?: string
}): Promise<YouTubeLiveResult> {
  const title = input.title || 'MagicSync Live'

  const stream = await youtubeRequest<{
    id?: string
    cdn?: { ingestionInfo?: { ingestionAddress?: string, streamName?: string } }
  }>(input.accessToken, '/liveStreams?part=snippet,cdn,contentDetails', {
    snippet: { title },
    cdn: { ingestionType: 'rtmp', resolution: 'variable', frameRate: 'variable' },
    contentDetails: { isReusable: false }
  })

  const ingestionAddress = stream.cdn?.ingestionInfo?.ingestionAddress
  const streamName = stream.cdn?.ingestionInfo?.streamName
  if (!stream.id || !ingestionAddress || !streamName) {
    throw new Error('YouTube did not return a live stream ingestion address or stream name')
  }

  const broadcast = await youtubeRequest<{ id?: string }>(
    input.accessToken,
    '/liveBroadcasts?part=snippet,status,contentDetails',
    {
      snippet: {
        title,
        description: input.description ?? '',
        scheduledStartTime: new Date().toISOString()
      },
      status: { privacyStatus: 'public', selfDeclaredMadeForKids: false },
      contentDetails: { enableAutoStart: true, enableAutoStop: true }
    }
  )

  if (!broadcast.id) {
    throw new Error('YouTube did not return a live broadcast id')
  }

  await youtubeRequest(
    input.accessToken,
    `/liveBroadcasts/bind?part=id,contentDetails&id=${encodeURIComponent(broadcast.id)}&streamId=${encodeURIComponent(stream.id)}`
  )

  return {
    liveVideoId: broadcast.id,
    rtmpUrl: ingestionAddress,
    streamKey: streamName
  }
}

/** Public watch URL for a YouTube live broadcast / its recording. */
export function youtubeWatchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`
}

export interface YouTubeEndResult {
  /** True when an unstarted broadcast was deleted (no recording exists). */
  deleted: boolean
  lifeCycleStatus: string | null
}

export interface YouTubeVideoDetails {
  videoId: string
  title: string | null
  description: string | null
  thumbnailUrl: string | null
  /** uploaded | processed | failed | rejected | deleted */
  uploadStatus: string | null
  privacyStatus: string | null
}

/**
 * Reads the finished video metadata for a broadcast that went live. Used to
 * store the recording thumbnail/title and to learn whether the archive is
 * actually available (YouTube can reject a recording). Best-effort.
 */
export async function fetchYouTubeVideoDetails(input: {
  accessToken: string
  videoId: string
}): Promise<YouTubeVideoDetails | null> {
  try {
    const response = await fetch(
      `${YOUTUBE_BASE}/videos?part=snippet,status&id=${encodeURIComponent(input.videoId)}`,
      { headers: { Authorization: `Bearer ${input.accessToken}` } }
    )
    const payload = await response.json().catch(() => ({})) as {
      items?: Array<{
        snippet?: {
          title?: string
          description?: string
          thumbnails?: Record<string, { url?: string }>
        }
        status?: {
          uploadStatus?: string
          privacyStatus?: string
        }
      }>
      error?: { message?: string }
    }
    if (!response.ok || payload.error) return null
    const item = payload.items?.[0]
    if (!item) return null
    const thumbs = item.snippet?.thumbnails ?? {}
    const thumbnailUrl = thumbs.maxres?.url
      ?? thumbs.high?.url
      ?? thumbs.medium?.url
      ?? thumbs.default?.url
      ?? null
    return {
      videoId: input.videoId,
      title: item.snippet?.title ?? null,
      description: item.snippet?.description ?? null,
      thumbnailUrl,
      uploadStatus: item.status?.uploadStatus ?? null,
      privacyStatus: item.status?.privacyStatus ?? null
    }
  }
  catch {
    return null
  }
}

/**
 * Ends a YouTube live broadcast when the operator stops the stream.
 *
 * A broadcast that was already live transitions to `complete`. A broadcast
 * that never started cannot transition, so it is deleted to keep it out of
 * the channel's upcoming/live list. A live or completed broadcast is never
 * deleted (it may hold the archived video).
 * Docs: POST /youtube/v3/liveBroadcasts/transition, DELETE /youtube/v3/liveBroadcasts
 */
export async function endYouTubeLiveBroadcast(input: {
  accessToken: string
  broadcastId: string
}): Promise<YouTubeEndResult> {
  const headers = {
    Authorization: `Bearer ${input.accessToken}`,
    'Content-Type': 'application/json'
  }
  const transition = await fetch(
    `${YOUTUBE_BASE}/liveBroadcasts/transition?part=status&broadcastStatus=complete&id=${encodeURIComponent(input.broadcastId)}`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        id: input.broadcastId,
        broadcastStatus: 'complete',
        part: 'status'
      })
    }
  )
  if (transition.ok) return { deleted: false, lifeCycleStatus: 'complete' }
  const transitionPayload = await transition.json().catch(() => ({})) as {
    error?: { message?: string }
  }
  if (transition.status === 404) return { deleted: false, lifeCycleStatus: null }

  // The transition was refused: check the broadcast lifecycle before doing
  // anything destructive.
  const statusResponse = await fetch(
    `${YOUTUBE_BASE}/liveBroadcasts?part=status&id=${encodeURIComponent(input.broadcastId)}`,
    { headers }
  )
  if (statusResponse.ok) {
    const statusPayload = await statusResponse.json().catch(() => ({})) as {
      items?: Array<{ status?: { lifeCycleStatus?: string } }>
    }
    const lifeCycle = statusPayload.items?.[0]?.status?.lifeCycleStatus
    if (lifeCycle === 'complete' || lifeCycle === 'revoked' || lifeCycle === 'abandoned') {
      return { deleted: false, lifeCycleStatus: lifeCycle ?? null }
    }
    if (lifeCycle === 'created' || lifeCycle === 'ready') {
      const deleted = await fetch(
        `${YOUTUBE_BASE}/liveBroadcasts?id=${encodeURIComponent(input.broadcastId)}`,
        { method: 'DELETE', headers }
      )
      if (deleted.ok || deleted.status === 404) {
        return { deleted: true, lifeCycleStatus: 'deleted' }
      }
      const deletePayload = await deleted.json().catch(() => ({})) as {
        error?: { message?: string }
      }
      throw new Error(
        `YouTube end broadcast failed: ${deletePayload.error?.message ?? deleted.status}`
      )
    }
  }

  throw new Error(
    `YouTube end broadcast failed: ${transitionPayload.error?.message ?? transition.status}`
  )
}
