import { test, expect, type APIResponse, type Page } from '@playwright/test'
import {
  createTestUser,
  createActiveBusiness,
  createTestSocialAccount,
  loginWith,
  waitForHydration,
} from './helpers/e2e-utils'

/**
 * Complete MagicSync Live workflow against the real dev server (no mocking):
 *
 * 1. Owner fan page setup through the authenticated live API (markdown,
 *    dollar tips, effects with image/video previews, Berlin location).
 * 2. Fan page editor UI: effects render, adding/saving a third effect
 *    persists across reload, and the markdown preview matches.
 * 3. Live session archive lifecycle through the session cookie: create a
 *    session, add a custom destination with public watch/recording links,
 *    start (location snapshot from the fan page), end, then read the public
 *    archive and the owner session list.
 * 4. Public pages: fan page stream card + links/markdown/tips/effects,
 *    livestreamers recent streams, live map past streams + Leaflet map, and
 *    the travel map stream card + map.
 * 5. Owner dashboard `/app/live` recent streams card and recording link.
 * 6. Fan editor asset picker modal (`effect-pick-image-0`) and file input.
 */

const CONTENT = '# E2E Stream\n\nHello **world**'
const SPARKLES_DESCRIPTION = 'Golden sparkles burst across the screen'
const CONFETTI_DESCRIPTION = 'Colorful confetti rains down'
const SPARKLES_IMAGE = 'https://picsum.photos/seed/sparkles/640/360'
const CONFETTI_IMAGE = 'https://picsum.photos/seed/confetti/640/360'
const SPARKLES_VIDEO = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
const CONFETTI_VIDEO = 'https://cdn.example.com/e2e-confetti.mp4'
const FIREWORKS_VIDEO = 'https://www.youtube.com/watch?v=fireworksE2E'
const LOCATION = { lat: 52.52, lng: 13.405, label: 'Berlin, DE' }
const WATCH_URL = 'https://www.facebook.com/watch/?v=1234567890'
const RECORDING_URL = 'https://www.facebook.com/122105892015267888/videos/1234567890'
const RTMP_URL = 'rtmps://example.com/live'
const STREAM_KEY = 'e2e-key'
const UI_TIMEOUT = 60_000
// Dev-mode Vite compiles each route on first visit; a cold heavy page can
// take over a minute before `domcontentloaded` fires.
const NAV_TIMEOUT = 180_000

interface FanEffectResponse {
  id: string
  label: string
  description: string
  priceCents: number
  imageUrl: string | null
  videoUrl: string | null
  kind: 'sound' | 'overlay'
  audioUrl: string | null
}

interface FanPackResponse {
  id: string
  label: string
  quantity: number
  priceCents: number
}

interface FanPageResponse {
  id: string
  businessId: string
  handle: string
  enabled: boolean
  settings: {
    content: string
    tipAmounts: number[]
    effects: FanEffectResponse[]
    effectPacks: FanPackResponse[]
    location: { lat: number, lng: number, label: string } | null
  }
}

interface DestinationResponse {
  id: string
  platform: string
  title: string | null
  description: string | null
  watchUrl: string | null
  recordingUrl: string | null
  streamKeyEncrypted?: string
}

interface SessionResponse {
  id: string
  title: string
  description?: string | null
  status: string
  locationLat?: number | null
  locationLng?: number | null
  locationLabel?: string | null
  destinations?: DestinationResponse[]
}

interface PublicStreamResponse {
  id: string
  handle: string
  title: string
  description: string | null
  status: 'live' | 'ended'
  live: boolean
  platform: string | null
  watchUrl: string | null
  recordingUrl: string | null
  location: { lat: number, lng: number, label: string } | null
}

async function expect2xx(response: APIResponse, label: string) {
  if (!response.ok()) {
    const body = await response.text().catch(() => '')
    throw new Error(`${label} failed (${response.status()}): ${body.slice(0, 800)}`)
  }
  expect(response.status(), label).toBeGreaterThanOrEqual(200)
  expect(response.status(), label).toBeLessThan(300)
}

async function gotoHydrated(page: Page, path: string) {
  await page.goto(path, { waitUntil: 'domcontentloaded', timeout: NAV_TIMEOUT })
  await waitForHydration(page)
}

test('fan page, archive lifecycle, and public/owner pages work end to end', async ({ page, request }) => {
  test.setTimeout(540_000)

  const suffix = `${Date.now().toString(36)}${Math.floor(Math.random() * 46656).toString(36)}`
  const handle = `e2e-live-${suffix}`
  const title = `E2E Berlin Live ${suffix}`
  const description = `Live from Berlin for the E2E archive ${suffix}`
  const localSessionId = `local-${suffix}`

  // Fresh verified user + active business, then browser/context auth via cookies.
  const user = await createTestUser(request)
  const business = await createActiveBusiness(request, user, `E2E Live Business ${suffix}`)
  // Connected platforms must appear as clickable links on the public fan page.
  await createTestSocialAccount(user.id, business.id, 'twitch', 'MagicSyncE2E')
  await createTestSocialAccount(
    user.id,
    business.id,
    'youtube',
    'MagicSync E2E Channel',
    'UCe2etestchannel0000000000',
  )
  await loginWith(page, user)
  const setActive = await page.request.post('/api/v1/business/active', {
    data: { businessId: business.id, isActive: true },
  })
  await expect2xx(setActive, 'set active business')

  // 1. Fan page setup through the real API.
  const ensureResponse = await page.request.post('/api/v1/live/fan', {
    data: { businessId: business.id },
  })
  await expect2xx(ensureResponse, 'ensure fan page')
  const ensured = await ensureResponse.json() as FanPageResponse
  expect(ensured.businessId).toBe(business.id)

  const updateResponse = await page.request.put('/api/v1/live/fan', {
    data: {
      businessId: business.id,
      handle,
      enabled: true,
      settings: {
        currency: 'USD',
        tipAmounts: [500, 1500],
        effects: [
          {
            id: 'sparkles',
            label: 'Sparkles',
            description: SPARKLES_DESCRIPTION,
            priceCents: 200,
            imageUrl: SPARKLES_IMAGE,
            videoUrl: SPARKLES_VIDEO,
          },
          {
            id: 'confetti',
            label: 'Confetti',
            description: CONFETTI_DESCRIPTION,
            priceCents: 500,
            imageUrl: CONFETTI_IMAGE,
            videoUrl: CONFETTI_VIDEO,
          },
        ],
        media: { priceCents: 1000, seconds: 30, moderated: true },
        subscriberTiers: [],
        message: 'Live from Berlin',
        content: CONTENT,
        accent: '#f59e0b',
        font: 'Inter',
        location: LOCATION,
      },
    },
  })
  await expect2xx(updateResponse, 'update fan page')
  const fanPage = await updateResponse.json() as FanPageResponse
  expect(fanPage.handle).toBe(handle)
  expect(fanPage.enabled).toBe(true)
  expect(fanPage.settings.content).toBe(CONTENT)
  expect(fanPage.settings.tipAmounts).toEqual([500, 1500])
  expect(fanPage.settings.location).toEqual(LOCATION)
  expect(fanPage.settings.effects).toHaveLength(2)
  expect(fanPage.settings.effects[0]).toMatchObject({
    id: 'sparkles',
    label: 'Sparkles',
    description: SPARKLES_DESCRIPTION,
    priceCents: 200,
    imageUrl: SPARKLES_IMAGE,
    videoUrl: SPARKLES_VIDEO,
  })
  expect(fanPage.settings.effects[1]).toMatchObject({
    id: 'confetti',
    label: 'Confetti',
    description: CONFETTI_DESCRIPTION,
    priceCents: 500,
    imageUrl: CONFETTI_IMAGE,
    videoUrl: CONFETTI_VIDEO,
  })

  // 2. Fan editor UI: existing effects render, add a third effect, save, reload.
  await gotoHydrated(page, `/app/business/${business.id}/live/fan`)
  await expect(page.getByTestId('effect-row-0')).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(page.getByTestId('effect-row-1')).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(page.getByTestId('effect-title-0')).toHaveValue('Sparkles', { timeout: UI_TIMEOUT })
  await expect(page.getByTestId('effect-price-0')).toHaveValue('2', { timeout: UI_TIMEOUT })
  await expect(page.getByTestId('effect-title-1')).toHaveValue('Confetti', { timeout: UI_TIMEOUT })
  await expect(page.getByTestId('effect-price-1')).toHaveValue('5', { timeout: UI_TIMEOUT })
  await expect(page.getByTestId('fan-tip-amounts')).toHaveValue('5, 15', { timeout: UI_TIMEOUT })
  await expect(page.getByTestId('fan-location-label')).toHaveValue(LOCATION.label, { timeout: UI_TIMEOUT })

  await page.getByTestId('effect-add').click()
  await expect(page.getByTestId('effect-row-2')).toBeVisible({ timeout: UI_TIMEOUT })
  await page.getByTestId('effect-title-2').fill('Fireworks')
  await page.getByTestId('effect-price-2').fill('3')
  await page.getByTestId('effect-description-2').fill('Bursts of fireworks over Berlin')
  await page.getByTestId('effect-video-2').fill(FIREWORKS_VIDEO)

  await page.getByTestId('fan-save').click()
  await expect(page.getByTestId('fan-note')).toContainText('Saved.', { timeout: UI_TIMEOUT })

  // The UI save must keep the markdown, tips and location from the API setup.
  const listAfterSave = await page.request.get(`/api/v1/live/fan?businessId=${business.id}`)
  await expect2xx(listAfterSave, 'list fan pages after UI save')
  const pagesAfterSave = await listAfterSave.json() as FanPageResponse[]
  const savedPage = pagesAfterSave.find(item => item.handle === handle)
  expect(savedPage, 'saved fan page is listed').toBeDefined()
  expect(savedPage!.settings.content).toContain('E2E Stream')
  expect(savedPage!.settings.content).toContain('world')
  expect(savedPage!.settings.tipAmounts).toEqual([500, 1500])
  expect(savedPage!.settings.location).toEqual(LOCATION)
  expect(savedPage!.settings.effects.map(effect => effect.label)).toEqual(['Sparkles', 'Confetti', 'Fireworks'])
  expect(savedPage!.settings.effects.map(effect => effect.kind)).toEqual(['overlay', 'overlay', 'overlay'])
  expect(savedPage!.settings.effectPacks.map(pack => [pack.quantity, pack.priceCents])).toEqual([[5, 500], [10, 500]])

  await page.reload({ waitUntil: 'domcontentloaded', timeout: NAV_TIMEOUT })
  await waitForHydration(page)
  await expect(page.getByTestId('effect-row-2')).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(page.getByTestId('effect-title-2')).toHaveValue('Fireworks', { timeout: UI_TIMEOUT })
  await expect(page.getByTestId('effect-price-2')).toHaveValue('3', { timeout: UI_TIMEOUT })
  await expect(page.getByTestId('effect-description-2')).toHaveValue('Bursts of fireworks over Berlin', { timeout: UI_TIMEOUT })
  await expect(page.getByTestId('effect-video-2')).toHaveValue(FIREWORKS_VIDEO, { timeout: UI_TIMEOUT })
  await expect(page.getByTestId('fan-tip-amounts')).toHaveValue('5, 15', { timeout: UI_TIMEOUT })
  await expect(page.getByTestId('fan-location-label')).toHaveValue(LOCATION.label, { timeout: UI_TIMEOUT })

  await page.getByTestId('fan-preview-toggle').click()
  const preview = page.getByTestId('fan-content-preview')
  await expect(preview).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(preview.getByRole('heading', { name: 'E2E Stream' })).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(preview.locator('strong')).toHaveText('world', { timeout: UI_TIMEOUT })

  // 3. Session archive lifecycle using the same authenticated browser request context.
  const createSessionResponse = await page.request.post('/api/v1/live/sessions', {
    data: {
      businessId: business.id,
      title,
      description,
      metadata: { localSessionId },
    },
  })
  await expect2xx(createSessionResponse, 'create live session')
  const session = await createSessionResponse.json() as SessionResponse
  expect(session.id).toBeTruthy()
  expect(session.title).toBe(title)
  expect(session.status).toBe('created')

  const addDestinationResponse = await page.request.post(`/api/v1/live/sessions/${session.id}/destinations`, {
    data: {
      platform: 'custom',
      rtmpUrl: RTMP_URL,
      streamKey: STREAM_KEY,
      title,
      description,
      watchUrl: WATCH_URL,
      recordingUrl: RECORDING_URL,
    },
  })
  await expect2xx(addDestinationResponse, 'add custom destination')
  const destinationResult = await addDestinationResponse.json() as {
    destination: DestinationResponse
    ingest: { rtmpUrl: string, streamKey: string }
  }
  expect(destinationResult.destination.platform).toBe('custom')
  expect(destinationResult.destination.title).toBe(title)
  expect(destinationResult.destination.description).toBe(description)
  expect(destinationResult.destination.watchUrl).toBe(WATCH_URL)
  expect(destinationResult.destination.recordingUrl).toBe(RECORDING_URL)
  expect(destinationResult.destination).not.toHaveProperty('streamKeyEncrypted')
  expect(destinationResult.ingest).toEqual({ rtmpUrl: RTMP_URL, streamKey: STREAM_KEY })

  const startResponse = await page.request.post(`/api/v1/live/sessions/${session.id}/start`)
  await expect2xx(startResponse, 'start live session')
  const started = await startResponse.json() as SessionResponse
  expect(started.status).toBe('live')
  expect(started.locationLat).toBe(LOCATION.lat)
  expect(started.locationLng).toBe(LOCATION.lng)
  expect(started.locationLabel).toBe(LOCATION.label)

  const endResponse = await page.request.post(`/api/v1/live/sessions/${session.id}/end`)
  await expect2xx(endResponse, 'end live session')
  expect(await endResponse.json()).toMatchObject({ ok: true })

  const getSessionResponse = await page.request.get(`/api/v1/live/sessions/${session.id}`)
  await expect2xx(getSessionResponse, 'get ended session')
  const endedSession = await getSessionResponse.json() as SessionResponse
  expect(endedSession.status).toBe('ended')
  expect(endedSession.locationLabel).toBe(LOCATION.label)

  const streamsResponse = await page.request.get('/api/v1/live/streams')
  await expect2xx(streamsResponse, 'list public streams')
  const publicStreams = await streamsResponse.json() as PublicStreamResponse[]
  const publicStream = publicStreams.find(item => item.id === session.id)
  expect(publicStream, 'public archive contains the ended stream').toBeDefined()
  expect(publicStream).toMatchObject({
    id: session.id,
    handle,
    title,
    description,
    status: 'ended',
    live: false,
    platform: 'custom',
    watchUrl: WATCH_URL,
    recordingUrl: RECORDING_URL,
    location: LOCATION,
  })

  const fanStreamsResponse = await page.request.get(`/api/v1/live/fan/${handle}/streams`)
  await expect2xx(fanStreamsResponse, 'list fan page streams')
  const fanStreams = await fanStreamsResponse.json() as PublicStreamResponse[]
  const fanStream = fanStreams.find(item => item.id === session.id)
  expect(fanStream, 'fan page stream list contains the ended stream').toBeDefined()
  expect(fanStream).toMatchObject({
    id: session.id,
    handle,
    title,
    description,
    status: 'ended',
    platform: 'custom',
    watchUrl: WATCH_URL,
    recordingUrl: RECORDING_URL,
    location: LOCATION,
  })

  const ownerSessionsResponse = await page.request.get(`/api/v1/live/sessions?businessId=${business.id}`)
  await expect2xx(ownerSessionsResponse, 'list owner sessions')
  const ownerSessions = await ownerSessionsResponse.json() as SessionResponse[]
  const ownerSession = ownerSessions.find(item => item.id === session.id)
  expect(ownerSession, 'owner session list contains the session').toBeDefined()
  const ownerDestination = ownerSession!.destinations?.find(item => item.id === destinationResult.destination.id)
  expect(ownerDestination, 'owner session includes the destination').toBeDefined()
  expect(ownerDestination).toMatchObject({
    platform: 'custom',
    watchUrl: WATCH_URL,
    recordingUrl: RECORDING_URL,
  })

  // 4. Public fan page: markdown, dollar tips/effects, stream card and links.
  await gotoHydrated(page, `/f/${handle}`)
  const pageContent = page.getByTestId('fan-page-content')
  await expect(pageContent).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(pageContent.getByRole('heading', { name: 'E2E Stream' })).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(pageContent.locator('strong')).toHaveText('world', { timeout: UI_TIMEOUT })

  // Connected platform links open the streamer's real channels.
  const twitchLink = page.getByTestId('social-link-twitch')
  await expect(twitchLink).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(twitchLink).toHaveAttribute('href', 'https://www.twitch.tv/magicsynce2e', { timeout: UI_TIMEOUT })
  const youtubeLink = page.getByTestId('social-link-youtube')
  await expect(youtubeLink).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(youtubeLink).toHaveAttribute('href', 'https://www.youtube.com/channel/UCe2etestchannel0000000000', { timeout: UI_TIMEOUT })

  const effectCards = page.getByTestId('effect-card')
  await expect(effectCards).toHaveCount(3, { timeout: UI_TIMEOUT })
  const sparklesCard = effectCards.filter({ hasText: 'Sparkles' })
  await expect(sparklesCard).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(sparklesCard.getByTestId('effect-kind')).toContainText('Overlay effect', { timeout: UI_TIMEOUT })
  await expect(sparklesCard).toContainText('$2', { timeout: UI_TIMEOUT })
  await expect(sparklesCard).toContainText(SPARKLES_DESCRIPTION, { timeout: UI_TIMEOUT })
  const sparklesPreviewImage = sparklesCard.getByTestId('effect-preview-image')
  await expect(sparklesPreviewImage).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(sparklesPreviewImage).toHaveAttribute('src', SPARKLES_IMAGE, { timeout: UI_TIMEOUT })
  await expect(sparklesCard.getByTestId('effect-preview-video-link')).toHaveAttribute('href', SPARKLES_VIDEO, { timeout: UI_TIMEOUT })
  await expect(page.getByTestId('effect-select-sparkles')).toBeVisible({ timeout: UI_TIMEOUT })

  const confettiCard = effectCards.filter({ hasText: 'Confetti' })
  await expect(confettiCard).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(confettiCard).toContainText('$5', { timeout: UI_TIMEOUT })
  await expect(confettiCard).toContainText(CONFETTI_DESCRIPTION, { timeout: UI_TIMEOUT })
  await expect(confettiCard.getByTestId('effect-preview-image')).toHaveAttribute('src', CONFETTI_IMAGE, { timeout: UI_TIMEOUT })
  await expect(confettiCard.getByTestId('effect-preview-video')).toBeVisible({ timeout: UI_TIMEOUT })

  const fireworksCard = effectCards.filter({ hasText: 'Fireworks' })
  await expect(fireworksCard).toContainText('$3', { timeout: UI_TIMEOUT })
  await expect(fireworksCard).toContainText('Bursts of fireworks over Berlin', { timeout: UI_TIMEOUT })

  const fanStreamsSection = page.getByTestId('fan-streams')
  await expect(fanStreamsSection).toBeVisible({ timeout: UI_TIMEOUT })
  const streamCard = fanStreamsSection.getByTestId('stream-card').filter({ hasText: title }).first()
  await expect(streamCard).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(streamCard).toContainText(title, { timeout: UI_TIMEOUT })
  await expect(streamCard).toContainText(description, { timeout: UI_TIMEOUT })
  await expect(streamCard).toContainText(LOCATION.label, { timeout: UI_TIMEOUT })
  const fanRecordingLink = streamCard.getByTestId('stream-recording-link')
  await expect(fanRecordingLink).toHaveAttribute('href', RECORDING_URL, { timeout: UI_TIMEOUT })
  await expect(fanRecordingLink).toHaveAttribute('target', '_blank', { timeout: UI_TIMEOUT })
  await expect(streamCard.getByTestId('stream-watch-link')).toHaveAttribute('href', WATCH_URL, { timeout: UI_TIMEOUT })

  // 4a. Tip page: hash tabs, dollar tips, effects/packs and the media picker.
  await gotoHydrated(page, `/f/${handle}/tip#tip`)
  await expect(page.getByTestId('tab-panel-tip')).toBeVisible({ timeout: UI_TIMEOUT })
  const tipButtons = page.getByTestId('tip-amount')
  await expect(tipButtons).toHaveCount(2, { timeout: UI_TIMEOUT })
  await expect(tipButtons.nth(0)).toHaveText('$5', { timeout: UI_TIMEOUT })
  await expect(tipButtons.nth(1)).toHaveText('$15', { timeout: UI_TIMEOUT })

  await page.getByTestId('tab-effect').click()
  await expect(page).toHaveURL(/#effect$/)
  const effectPanel = page.getByTestId('tab-panel-effect')
  await expect(effectPanel).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(effectPanel.getByTestId('effect-card')).toHaveCount(3, { timeout: UI_TIMEOUT })
  await expect(page.getByTestId('effect-pack-card')).toHaveCount(2, { timeout: UI_TIMEOUT })
  await expect(page.getByTestId('effect-pack-card').first()).toContainText('$5', { timeout: UI_TIMEOUT })

  await page.getByTestId('tab-media').click()
  await expect(page).toHaveURL(/#media$/)
  const mediaPanel = page.getByTestId('tab-panel-media')
  await expect(mediaPanel).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(mediaPanel.getByTestId('media-type-youtube')).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(mediaPanel.getByTestId('media-type-image')).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(mediaPanel.getByTestId('media-type-message')).toBeVisible({ timeout: UI_TIMEOUT })
  await mediaPanel.getByTestId('media-type-youtube').click()
  await mediaPanel.getByTestId('media-youtube-url').fill('https://youtu.be/dQw4w9WgXcQ')
  await expect(mediaPanel.getByTestId('media-youtube-preview')).toHaveAttribute(
    'src',
    'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    { timeout: UI_TIMEOUT },
  )
  await mediaPanel.getByTestId('media-type-image').click()
  await mediaPanel.getByTestId('media-image-input').setInputFiles({
    name: 'e2e-pixel.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3Q6wAAAABJRU5ErkJggg==',
      'base64',
    ),
  })
  await expect(mediaPanel.getByTestId('media-image-preview')).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(mediaPanel.getByTestId('media-image-preview')).toHaveAttribute(
    'src',
    /\/api\/v1\/live\/fan\/.*\/media\/.+\.png/,
    { timeout: UI_TIMEOUT },
  )
  await mediaPanel.getByTestId('media-type-message').click()
  await expect(mediaPanel.getByTestId('media-message-input')).toBeVisible({ timeout: UI_TIMEOUT })

  // 4b. Public livestreamers directory recent streams.
  await gotoHydrated(page, '/livestreamers')
  const recentStreamsSection = page.getByTestId('recent-streams')
  await expect(recentStreamsSection).toBeVisible({ timeout: UI_TIMEOUT })
  const recentStreamCard = recentStreamsSection.getByTestId('recent-stream').filter({ hasText: title }).first()
  await expect(recentStreamCard).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(recentStreamCard).toContainText(title, { timeout: UI_TIMEOUT })
  await expect(recentStreamCard).toContainText(LOCATION.label, { timeout: UI_TIMEOUT })
  const recentRecordingLink = recentStreamCard.getByTestId('recent-stream-recording-link')
  await expect(recentRecordingLink).toHaveAttribute('href', RECORDING_URL, { timeout: UI_TIMEOUT })
  await expect(recentRecordingLink).toHaveAttribute('target', '_blank', { timeout: UI_TIMEOUT })

  // 4c. Public live map with past streams and a real Leaflet map container.
  await gotoHydrated(page, '/live-map')
  const liveMap = page.getByTestId('live-stream-map')
  await expect(liveMap).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(liveMap).toHaveClass(/leaflet-container/, { timeout: UI_TIMEOUT })
  const pastStreamsSection = page.getByTestId('past-streams')
  await expect(pastStreamsSection).toBeVisible({ timeout: UI_TIMEOUT })
  const pastStreamCard = pastStreamsSection.getByTestId('past-stream-card').filter({ hasText: title }).first()
  await expect(pastStreamCard).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(pastStreamCard).toContainText(title, { timeout: UI_TIMEOUT })
  await expect(pastStreamCard).toContainText(LOCATION.label, { timeout: UI_TIMEOUT })
  const pastRecordingLink = pastStreamCard.getByTestId('past-stream-recording-link')
  await expect(pastRecordingLink).toHaveAttribute('href', RECORDING_URL, { timeout: UI_TIMEOUT })
  await expect(pastRecordingLink).toHaveAttribute('target', '_blank', { timeout: UI_TIMEOUT })

  // 4d. Travel map page with the stream card and Leaflet map.
  await gotoHydrated(page, `/t/${handle}`)
  const travelStreamCard = page.getByTestId('travel-stream-card').filter({ hasText: title }).first()
  await expect(travelStreamCard).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(travelStreamCard).toContainText(title, { timeout: UI_TIMEOUT })
  await expect(travelStreamCard).toContainText(LOCATION.label, { timeout: UI_TIMEOUT })
  const travelMap = page.getByTestId('live-stream-map')
  await expect(travelMap).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(travelMap).toHaveClass(/leaflet-container/, { timeout: UI_TIMEOUT })

  // 5. Owner dashboard recent streams card.
  await gotoHydrated(page, '/app/live')
  const myRecentStreams = page.getByTestId('my-recent-streams')
  await expect(myRecentStreams).toBeVisible({ timeout: UI_TIMEOUT })
  const myStreamCard = myRecentStreams.getByTestId('my-stream-card').filter({ hasText: title }).first()
  await expect(myStreamCard).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(myStreamCard).toContainText(title, { timeout: UI_TIMEOUT })
  await expect(myStreamCard).toContainText(description, { timeout: UI_TIMEOUT })
  await expect(myStreamCard).toContainText(LOCATION.label, { timeout: UI_TIMEOUT })
  const myRecordingLink = myStreamCard.getByTestId('my-stream-recording-link')
  await expect(myRecordingLink).toHaveAttribute('href', RECORDING_URL, { timeout: UI_TIMEOUT })
  await expect(myRecordingLink).toHaveAttribute('target', '_blank', { timeout: UI_TIMEOUT })

  // 6. Fan editor effects: asset picker modal opens and upload input exists.
  await gotoHydrated(page, `/app/business/${business.id}/live/fan`)
  await expect(page.getByTestId('effect-row-0')).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(page.getByTestId('effect-upload-image-0')).toBeVisible({ timeout: UI_TIMEOUT })
  const effectFileInput = page.locator('[data-testid="effect-file-input"]')
  await expect(effectFileInput).toHaveCount(1, { timeout: UI_TIMEOUT })
  await expect(effectFileInput).toBeAttached({ timeout: UI_TIMEOUT })

  await page.getByTestId('effect-pick-image-0').click()
  await expect(page.getByTestId('image-picker')).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(page.getByText('Insert an image', { exact: true }).first()).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(page.getByText('From your business assets.', { exact: true }).first()).toBeVisible({ timeout: UI_TIMEOUT })
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('image-picker')).toBeHidden({ timeout: 15_000 })

  // Sound effect + send-pack settings persist through the editor.
  await expect(page.getByTestId('pack-row-0')).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(page.getByTestId('pack-row-1')).toBeVisible({ timeout: UI_TIMEOUT })
  await expect(page.getByTestId('pack-quantity-0')).toHaveValue('5', { timeout: UI_TIMEOUT })
  await expect(page.getByTestId('pack-price-0')).toHaveValue('5', { timeout: UI_TIMEOUT })

  await page.getByTestId('effect-add').click()
  await expect(page.getByTestId('effect-row-3')).toBeVisible({ timeout: UI_TIMEOUT })
  await page.getByTestId('effect-title-3').fill('Airhorn')
  await page.getByTestId('effect-price-3').fill('3')
  await page.getByTestId('effect-description-3').fill('Loud airhorn sound')
  await page.getByTestId('effect-kind-sound-3').click()
  await expect(page.getByTestId('effect-audio-3')).toBeVisible({ timeout: UI_TIMEOUT })
  await page.getByTestId('effect-audio-3').fill('https://cdn.example.com/airhorn.mp3')
  await page.getByTestId('fan-save').click()
  await expect(page.getByTestId('fan-note')).toContainText('Saved.', { timeout: UI_TIMEOUT })

  const reloaded = await page.request.get(`/api/v1/live/fan?businessId=${business.id}`)
  await expect2xx(reloaded, 'list fan pages after sound effect save')
  const pagesAfterSound = await reloaded.json() as FanPageResponse[]
  const soundPage = pagesAfterSound.find(item => item.handle === handle)
  expect(soundPage?.settings.effectPacks).toHaveLength(2)
  const soundEffect = soundPage?.settings.effects.find(effect => effect.label === 'Airhorn')
  expect(soundEffect).toBeDefined()
  expect(soundEffect).toMatchObject({
    kind: 'sound',
    audioUrl: 'https://cdn.example.com/airhorn.mp3',
    priceCents: 300,
    description: 'Loud airhorn sound',
  })
})
