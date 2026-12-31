/**
 * Public live-stream archive: pure assembly of past/current broadcasts from
 * session + destination rows. Kept pure so the shape is unit-testable.
 */
import { normalizePublicUrl, parseStreamLocation, type StreamLocation } from './live-broadcast-urls.ts'

export interface ArchiveSessionRow {
  id: string
  businessId: string
  title: string
  description: string | null
  status: string
  startedAt: Date | null
  endedAt: Date | null
  locationLat: number | null
  locationLng: number | null
  locationLabel: string | null
}

export interface ArchiveDestinationRow {
  id: string
  sessionId: string
  platform: string
  accountName: string | null
  title: string | null
  description: string | null
  watchUrl: string | null
  recordingUrl: string | null
  thumbnailUrl: string | null
}

export interface PublicStreamDestination {
  id: string
  platform: string
  accountName: string | null
  title: string | null
  description: string | null
  watchUrl: string | null
  recordingUrl: string | null
  thumbnailUrl: string | null
}

export interface PublicStream {
  id: string
  handle: string
  title: string
  description: string | null
  status: 'live' | 'ended'
  live: boolean
  platform: string | null
  /** Public URL to watch the stream on the platform. */
  watchUrl: string | null
  /** Public URL of the finished recording / VOD. */
  recordingUrl: string | null
  thumbnailUrl: string | null
  location: StreamLocation | null
  startedAt: Date | null
  endedAt: Date | null
  fanPagePath: string
  destinations: PublicStreamDestination[]
}

/**
 * Builds the public archive entry for one session. Returns null when the
 * session never went live or none of its destinations has a public URL
 * (nothing for a viewer to open).
 */
export function buildPublicStream(input: {
  session: ArchiveSessionRow
  destinations: ArchiveDestinationRow[]
  handle: string
}): PublicStream | null {
  const { session } = input
  if (session.status !== 'live' && session.status !== 'ended') return null
  const live = session.status === 'live'
  const destinations: PublicStreamDestination[] = []
  for (const destination of input.destinations) {
    const watchUrl = normalizePublicUrl(destination.watchUrl)
    const recordingUrl = normalizePublicUrl(destination.recordingUrl)
    const thumbnailUrl = normalizePublicUrl(destination.thumbnailUrl)
    if (!watchUrl && !recordingUrl) continue
    destinations.push({
      id: destination.id,
      platform: destination.platform,
      accountName: destination.accountName,
      title: destination.title,
      description: destination.description,
      watchUrl,
      recordingUrl,
      thumbnailUrl
    })
  }
  if (destinations.length === 0) return null

  // When live, prefer the live watch URL; after ending, prefer a recording.
  const primary = (live
    ? destinations.find(item => item.watchUrl)
    : destinations.find(item => item.recordingUrl) ?? destinations.find(item => item.watchUrl))
    ?? destinations[0]!
  const watchUrl = destinations.find(item => item.watchUrl)?.watchUrl ?? null
  const recordingUrl = destinations.find(item => item.recordingUrl)?.recordingUrl ?? null
  const thumbnailUrl = destinations.find(item => item.thumbnailUrl)?.thumbnailUrl ?? null
  const description = primary.description?.trim()
    || session.description?.trim()
    || null
  const title = primary.title?.trim() || session.title.trim() || 'Live stream'
  const location = parseStreamLocation({
    lat: session.locationLat,
    lng: session.locationLng,
    label: session.locationLabel ?? ''
  })

  return {
    id: session.id,
    handle: input.handle,
    title,
    description,
    status: live ? 'live' : 'ended',
    live,
    platform: primary.platform,
    watchUrl,
    recordingUrl,
    thumbnailUrl,
    location,
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    fanPagePath: `/f/${input.handle}`,
    destinations
  }
}

/** Compact summary attached to streamer directory / map entries. */
export interface StreamerLatestStream {
  id: string
  title: string
  platform: string | null
  live: boolean
  watchUrl: string | null
  recordingUrl: string | null
  thumbnailUrl: string | null
  startedAt: Date | null
  fanPagePath: string
}

export function summarizeStreamsByHandle(streams: PublicStream[]): Map<string, {
  streamCount: number
  lastStreamAt: Date | null
  latestStream: StreamerLatestStream | null
}> {
  const grouped = new Map<string, PublicStream[]>()
  for (const stream of streams) {
    const list = grouped.get(stream.handle) ?? []
    list.push(stream)
    grouped.set(stream.handle, list)
  }
  const result = new Map<string, {
    streamCount: number
    lastStreamAt: Date | null
    latestStream: StreamerLatestStream | null
  }>()
  for (const [handle, list] of grouped) {
    const sorted = [...list].sort((a, b) => {
      const liveDiff = Number(b.live) - Number(a.live)
      if (liveDiff !== 0) return liveDiff
      return (b.startedAt?.getTime() ?? 0) - (a.startedAt?.getTime() ?? 0)
    })
    const latest = sorted[0]!
    result.set(handle, {
      streamCount: list.length,
      lastStreamAt: list.reduce<Date | null>((latestDate, stream) => {
        const at = stream.startedAt
        if (!at) return latestDate
        return !latestDate || at.getTime() > latestDate.getTime() ? at : latestDate
      }, null),
      latestStream: {
        id: latest.id,
        title: latest.title,
        platform: latest.platform,
        live: latest.live,
        watchUrl: latest.watchUrl,
        recordingUrl: latest.recordingUrl,
        thumbnailUrl: latest.thumbnailUrl,
        startedAt: latest.startedAt,
        fanPagePath: latest.fanPagePath
      }
    })
  }
  return result
}
