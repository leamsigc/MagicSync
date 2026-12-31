import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  descriptionFromInput,
  instagramProfileUrl,
  kickChannelUrl,
  locationFromMetadata,
  normalizePublicUrl,
  platformWatchUrl,
  tiktokProfileUrl
} from '../server/utils/live-broadcast-urls.ts'
import { buildPublicStream, summarizeStreamsByHandle } from '../server/utils/live-archive.ts'
import { facebookWatchUrl, normalizeFacebookPermalink } from '../server/services/facebook-live.service.ts'
import { youtubeWatchUrl } from '../server/services/youtube-live.service.ts'
import { twitchChannelUrl } from '../server/services/twitch-live.service.ts'

describe('live broadcast URLs', () => {
  it('builds per-platform public URLs', () => {
    assert.equal(facebookWatchUrl('123'), 'https://www.facebook.com/watch/?v=123')
    assert.equal(youtubeWatchUrl('abc'), 'https://www.youtube.com/watch?v=abc')
    assert.equal(twitchChannelUrl('Streamer_1'), 'https://www.twitch.tv/streamer_1')
    assert.equal(kickChannelUrl('@KickUser'), 'https://kick.com/kickuser')
    assert.equal(tiktokProfileUrl('@tiktok.user'), 'https://www.tiktok.com/@tiktok.user')
    assert.equal(instagramProfileUrl('insta_user'), 'https://www.instagram.com/insta_user/')
  })

  it('rejects display names that are not valid platform handles', () => {
    assert.equal(twitchChannelUrl('Chatino Podcast'), null)
    assert.equal(kickChannelUrl('Chatino Podcast'), null)
    assert.equal(tiktokProfileUrl('has spaces'), null)
    assert.equal(instagramProfileUrl(''), null)
  })

  it('maps platforms to watch URLs and keeps custom null', () => {
    assert.equal(
      platformWatchUrl('facebook', { liveVideoId: 'v1' }),
      'https://www.facebook.com/watch/?v=v1'
    )
    assert.equal(
      platformWatchUrl('youtube', { liveVideoId: 'v2' }),
      'https://www.youtube.com/watch?v=v2'
    )
    assert.equal(
      platformWatchUrl('twitch', { accountName: 'ChannelOne' }),
      'https://www.twitch.tv/channelone'
    )
    assert.equal(platformWatchUrl('kick', { accountName: 'kicker' }), 'https://kick.com/kicker')
    assert.equal(platformWatchUrl('custom', { accountName: 'x' }), null)
  })

  it('normalizes relative Facebook permalinks', () => {
    assert.equal(
      normalizeFacebookPermalink('/122105892015267888/videos/1607293464496037'),
      'https://www.facebook.com/122105892015267888/videos/1607293464496037'
    )
    assert.equal(
      normalizeFacebookPermalink('https://facebook.com/page/videos/1'),
      'https://facebook.com/page/videos/1'
    )
    assert.equal(normalizeFacebookPermalink(''), null)
  })

  it('only accepts http(s) public URLs', () => {
    assert.equal(normalizePublicUrl('https://example.com/a'), 'https://example.com/a')
    assert.equal(normalizePublicUrl('javascript:alert(1)'), null)
    assert.equal(normalizePublicUrl('data:text/html,hi'), null)
    assert.equal(normalizePublicUrl('not a url'), null)
    assert.equal(normalizePublicUrl(''), null)
  })
})

describe('session metadata helpers', () => {
  it('reads a location from metadata object or JSON string', () => {
    assert.deepEqual(
      locationFromMetadata({ location: { lat: 52.52, lng: 13.405, label: 'Berlin' } }),
      { lat: 52.52, lng: 13.405, label: 'Berlin' }
    )
    assert.deepEqual(
      locationFromMetadata('{"lat": 40.7, "lng": -74, "label": "NYC"}'),
      { lat: 40.7, lng: -74, label: 'NYC' }
    )
    assert.equal(locationFromMetadata({ lat: 200, lng: 0 }), null)
    assert.equal(locationFromMetadata('not json'), null)
  })

  it('reads description from the body first, then metadata', () => {
    assert.equal(
      descriptionFromInput({ description: '  Match day  ', metadata: { description: 'meta' } }),
      'Match day'
    )
    assert.equal(
      descriptionFromInput({ metadata: { description: 'From metadata' } }),
      'From metadata'
    )
    assert.equal(descriptionFromInput({ metadata: '{"description":"JSON meta"}' }), 'JSON meta')
    assert.equal(descriptionFromInput({}), null)
  })
})

const baseSession = {
  id: 'session-1',
  businessId: 'biz-1',
  title: 'Sunday match',
  description: 'Session description',
  status: 'ended',
  startedAt: new Date('2027-01-01T18:00:00Z'),
  endedAt: new Date('2027-01-01T19:00:00Z'),
  locationLat: 52.52,
  locationLng: 13.405,
  locationLabel: 'Berlin'
}

const facebookDestination = {
  id: 'dest-fb',
  sessionId: 'session-1',
  platform: 'facebook',
  accountName: 'Chatino Podcast',
  title: 'Match day live',
  description: 'Broadcast description',
  watchUrl: 'https://www.facebook.com/watch/?v=1',
  recordingUrl: 'https://www.facebook.com/122105892015267888/videos/1',
  thumbnailUrl: 'https://cdn.example.com/thumb.jpg'
}

describe('public live archive assembly', () => {
  it('exposes ended broadcasts with recording + watch links and location', () => {
    const stream = buildPublicStream({
      session: baseSession,
      destinations: [facebookDestination],
      handle: 'berlin-live'
    })
    assert.ok(stream)
    assert.equal(stream.id, 'session-1')
    assert.equal(stream.handle, 'berlin-live')
    assert.equal(stream.title, 'Match day live')
    assert.equal(stream.description, 'Broadcast description')
    assert.equal(stream.live, false)
    assert.equal(stream.platform, 'facebook')
    assert.equal(stream.watchUrl, 'https://www.facebook.com/watch/?v=1')
    assert.equal(stream.recordingUrl, 'https://www.facebook.com/122105892015267888/videos/1')
    assert.deepEqual(stream.location, { lat: 52.52, lng: 13.405, label: 'Berlin' })
    assert.equal(stream.fanPagePath, '/f/berlin-live')
    assert.equal(stream.destinations.length, 1)
  })

  it('prefers the live watch URL while the session is live', () => {
    const stream = buildPublicStream({
      session: { ...baseSession, status: 'live', endedAt: null },
      destinations: [facebookDestination],
      handle: 'berlin-live'
    })
    assert.ok(stream)
    assert.equal(stream.live, true)
    assert.equal(stream.status, 'live')
    assert.equal(stream.watchUrl, 'https://www.facebook.com/watch/?v=1')
  })

  it('falls back to the session title/description when broadcast details are empty', () => {
    const stream = buildPublicStream({
      session: baseSession,
      destinations: [{ ...facebookDestination, title: null, description: null }],
      handle: 'berlin-live'
    })
    assert.ok(stream)
    assert.equal(stream.title, 'Sunday match')
    assert.equal(stream.description, 'Session description')
  })

  it('hides sessions that never went live or have no public links', () => {
    assert.equal(buildPublicStream({
      session: { ...baseSession, status: 'created' },
      destinations: [facebookDestination],
      handle: 'berlin-live'
    }), null)
    assert.equal(buildPublicStream({
      session: baseSession,
      destinations: [{ ...facebookDestination, watchUrl: null, recordingUrl: null }],
      handle: 'berlin-live'
    }), null)
  })

  it('returns a null location when the session has no snapshot', () => {
    const stream = buildPublicStream({
      session: { ...baseSession, locationLat: null, locationLng: null, locationLabel: null },
      destinations: [facebookDestination],
      handle: 'berlin-live'
    })
    assert.ok(stream)
    assert.equal(stream.location, null)
  })

  it('summarizes stream counts and latest streams per handle', () => {
    const older = buildPublicStream({
      session: { ...baseSession, id: 'older', startedAt: new Date('2026-12-01T10:00:00Z') },
      destinations: [{ ...facebookDestination, id: 'd-old', recordingUrl: 'https://www.facebook.com/old' }],
      handle: 'berlin-live'
    })!
    const newer = buildPublicStream({
      session: { ...baseSession, id: 'newer', status: 'live', endedAt: null },
      destinations: [{ ...facebookDestination, id: 'd-new' }],
      handle: 'berlin-live'
    })!
    const summary = summarizeStreamsByHandle([older, newer]).get('berlin-live')
    assert.ok(summary)
    assert.equal(summary.streamCount, 2)
    assert.equal(summary.latestStream?.id, 'newer')
    assert.equal(summary.latestStream?.live, true)
    assert.equal(summary.lastStreamAt?.toISOString(), '2027-01-01T18:00:00.000Z')
  })
})
