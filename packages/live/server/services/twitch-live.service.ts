/**
 * Twitch Live helpers.
 *
 * Twitch does not create a live video via API; the broadcaster's stream key
 * is fetched from Helix and publishing uses the standard RTMPS ingest.
 * Docs: GET /helix/streams/key?broadcaster_id=...
 */
export interface TwitchLiveResult {
  rtmpUrl: string
  streamKey: string
}

export async function createTwitchLive(input: {
  accessToken: string
  broadcasterId: string
  clientId?: string
}): Promise<TwitchLiveResult> {
  const clientId = input.clientId || process.env.NUXT_TWITCH_CLIENT_ID
  if (!clientId) {
    throw new Error('Twitch client id is not configured')
  }

  const response = await fetch(
    `https://api.twitch.tv/helix/streams/key?broadcaster_id=${encodeURIComponent(input.broadcasterId)}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${input.accessToken}`,
        'Client-Id': clientId
      }
    }
  )
  const payload = await response.json().catch(() => ({})) as {
    data?: Array<{ stream_key?: string }>
    message?: string
    error?: string
  }

  const streamKey = payload.data?.[0]?.stream_key
  if (!response.ok || !streamKey) {
    throw new Error(
      `Twitch stream key request failed: ${payload.message ?? payload.error ?? response.status}`
    )
  }

  return {
    rtmpUrl: 'rtmps://live.twitch.tv:443/app',
    streamKey
  }
}

/** Public channel URL from a Twitch login (falls back to slugified name). */
export function twitchChannelUrl(loginOrName: string | null | undefined): string | null {
  const raw = (loginOrName ?? '').trim().replace(/^@/, '')
  if (!raw) return null
  const slug = /^[A-Za-z0-9_]{2,30}$/.test(raw) ? raw.toLowerCase() : null
  return slug ? `https://www.twitch.tv/${slug}` : null
}

function twitchClientId(explicit?: string): string | null {
  return explicit || process.env.NUXT_TWITCH_CLIENT_ID || null
}

/** Resolves a broadcaster's channel login and avatar from Helix. Best-effort. */
export async function fetchTwitchChannel(input: {
  accessToken: string
  broadcasterId: string
  clientId?: string
}): Promise<{ login: string, displayName: string, profileImageUrl: string | null } | null> {
  const clientId = twitchClientId(input.clientId)
  if (!clientId) return null
  try {
    const response = await fetch(
      `https://api.twitch.tv/helix/users?id=${encodeURIComponent(input.broadcasterId)}`,
      {
        headers: {
          Authorization: `Bearer ${input.accessToken}`,
          'Client-Id': clientId
        }
      }
    )
    const payload = await response.json().catch(() => ({})) as {
      data?: Array<{ login?: string, display_name?: string, profile_image_url?: string }>
    }
    const user = payload.data?.[0]
    if (!response.ok || !user?.login) return null
    return {
      login: user.login,
      displayName: user.display_name ?? user.login,
      profileImageUrl: user.profile_image_url ?? null
    }
  }
  catch {
    return null
  }
}

/**
 * Finds the archived VOD created for a stream that just ended. Twitch takes a
 * short moment to publish the VOD; returns null when it is not available yet.
 */
export async function fetchTwitchLatestArchive(input: {
  accessToken: string
  broadcasterId: string
  clientId?: string
  /** Only return an archive created at/after this instant (minus slack). */
  since?: Date | null
}): Promise<{ videoId: string, url: string, thumbnailUrl: string | null, title: string | null, createdAt: Date | null } | null> {
  const clientId = twitchClientId(input.clientId)
  if (!clientId) return null
  try {
    const response = await fetch(
      `https://api.twitch.tv/helix/videos?user_id=${encodeURIComponent(input.broadcasterId)}&type=archive&first=5&sort=time`,
      {
        headers: {
          Authorization: `Bearer ${input.accessToken}`,
          'Client-Id': clientId
        }
      }
    )
    const payload = await response.json().catch(() => ({})) as {
      data?: Array<{
        id?: string
        title?: string
        created_at?: string
        thumbnail_url?: string
      }>
    }
    if (!response.ok || !payload.data?.length) return null
    const cutoff = input.since ? input.since.getTime() - 15 * 60 * 1000 : 0
    const match = payload.data.find((video) => {
      if (!video.id) return false
      const created = video.created_at ? new Date(video.created_at).getTime() : Number.NaN
      return Number.isNaN(created) || created >= cutoff
    }) ?? payload.data[0]
    if (!match?.id) return null
    const thumbnail = match.thumbnail_url
      ? match.thumbnail_url.replace('%{width}', '480').replace('%{height}', '270')
      : null
    return {
      videoId: match.id,
      url: `https://www.twitch.tv/videos/${encodeURIComponent(match.id)}`,
      thumbnailUrl: thumbnail,
      title: match.title ?? null,
      createdAt: match.created_at ? new Date(match.created_at) : null
    }
  }
  catch {
    return null
  }
}
