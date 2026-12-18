import { test, expect, type APIRequestContext } from '@playwright/test'
import { createClient, type Client } from '@libsql/client'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { authHeaders, createActiveBusiness, createTestUser, type TestUser } from './helpers/e2e-utils'


const BASE = 'http://localhost:3000'

let authed: APIRequestContext
let user: TestUser
let businessId: string
let chatSessionId = ''
let dbClient: Client | null = null

function db(): Client {
  if (!dbClient) {
    const envPath = fileURLToPath(new URL('../../../../.env', import.meta.url))
    const env = readFileSync(envPath, 'utf8')
    const read = (key: string): string => env.match(new RegExp(`^${key}=(.*)$`, 'm'))![1]!.trim()
    dbClient = createClient({ url: read('NUXT_TURSO_DATABASE_URL'), authToken: read('NUXT_TURSO_AUTH_TOKEN') })
  }
  return dbClient
}

async function seedChatMessage(sessionId: string, platform: string, externalId: string, message: string, receivedAt: number): Promise<void> {
  await db().execute({
    sql: 'INSERT INTO live_chat_messages (id, session_id, platform, external_id, author_id, author_name, message, created_at, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    args: [crypto.randomUUID(), sessionId, platform, externalId, `author-${externalId}`, 'E2E Viewer', message, receivedAt, receivedAt],
  })
}

async function chatHistory(sessionId: string, query = ''): Promise<Array<{ platform: string, message: string }>> {
  const res = await authed.get(`/api/v1/live/sessions/${sessionId}/chat/history${query}`, { headers: authHeaders(user) })
  expect(res.ok(), `history${query} returned ${res.status()}`).toBeTruthy()
  return await res.json() as Array<{ platform: string, message: string }>
}

async function readSseMessages(path: string, count: number): Promise<Array<Record<string, unknown>>> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15000)
  try {
    const response = await fetch(`${BASE}${path}`, { headers: authHeaders(user), signal: controller.signal })
    expect(response.headers.get('content-type'), 'SSE content type').toContain('text/event-stream')
    const reader = response.body!.getReader()
    const decoder = new TextDecoder()
    const messages: Array<Record<string, unknown>> = []
    let buffer = ''
    while (messages.length < count) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        if (line.startsWith('data: ')) messages.push(JSON.parse(line.slice(6)) as Record<string, unknown>)
      }
    }
    await reader.cancel()
    return messages
  }
  finally {
    clearTimeout(timer)
    controller.abort()
  }
}

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(180_000)
  authed = await playwright.request.newContext({ baseURL: BASE })
  user = await createTestUser(authed)
  const business = await createActiveBusiness(authed, user, 'Platform Live E2E')
  businessId = business.id
})

test.describe.configure({ mode: 'serial' })

test('01 anonymous callers are refused', async ({ playwright }) => {
  test.setTimeout(120_000)
  const anon = await playwright.request.newContext({ baseURL: BASE })
  const res = await anon.get('/api/v1/live/sessions')
  expect(res.status(), 'anonymous refused').toBe(401)
  await anon.dispose()
})

test('02 session callers must pass a businessId', async () => {
  test.setTimeout(120_000)
  const res = await authed.post('/api/v1/live/sessions', {
    headers: authHeaders(user),
    data: { title: 'No business' },
  })
  expect(res.status(), 'missing businessId refused').toBe(400)
})

test('03 a session is created, listed, read, and ended', async () => {
  test.setTimeout(180_000)
  const title = `E2E live ${Date.now()}`

  const created = await authed.post('/api/v1/live/sessions', {
    headers: authHeaders(user),
    data: { title, businessId },
  })
  expect(created.ok(), 'session created').toBeTruthy()
  const createdBody = await created.json() as { id?: string, status?: string }
  const sessionId = createdBody.id ?? (createdBody as { data?: { id: string } }).data?.id
  expect(sessionId, 'session id returned').toBeTruthy()
  expect(createdBody.status ?? (createdBody as { data?: { status: string } }).data?.status, 'initial state').toBe('created')

  const list = await authed.get(`/api/v1/live/sessions?businessId=${businessId}`, { headers: authHeaders(user) })
  expect(list.ok(), 'sessions listed').toBeTruthy()
  const listBody = await list.json() as { sessions?: Array<{ id: string }> } | Array<{ id: string }>
  const rows = Array.isArray(listBody) ? listBody : (listBody.sessions ?? [])
  expect(rows.some(s => s.id === sessionId), 'created session in list').toBeTruthy()

  const single = await authed.get(`/api/v1/live/sessions/${sessionId}`, { headers: authHeaders(user) })
  expect(single.ok(), 'single session readable').toBeTruthy()
  const singleBody = await single.json() as { title?: string }
  expect(singleBody.title ?? '', 'title round-trips').toBe(title)

  const ended = await authed.post(`/api/v1/live/sessions/${sessionId}/end`, { headers: authHeaders(user) })
  expect(ended.ok(), 'session ended').toBeTruthy()

  const after = await authed.get(`/api/v1/live/sessions/${sessionId}`, { headers: authHeaders(user) })
  const afterBody = await after.json() as { status?: string }
  expect(afterBody.status ?? '', 'terminal state is ended').toBe('ended')
})

test('04 a second END is tolerated by the state machine', async () => {
  test.setTimeout(120_000)
  const title = `E2E live double ${Date.now()}`
  const created = await authed.post('/api/v1/live/sessions', {
    headers: authHeaders(user),
    data: { title, businessId },
  })
  expect(created.ok()).toBeTruthy()
  const createdBody = await created.json() as { id?: string }
  const sessionId = createdBody.id!

  await authed.post(`/api/v1/live/sessions/${sessionId}/end`, { headers: authHeaders(user) })
  const again = await authed.post(`/api/v1/live/sessions/${sessionId}/end`, { headers: authHeaders(user) })
  expect(again.status(), 'idempotent end').toBeLessThan(500)
})

test('05 unified chat history aggregates every platform for empty and ALL filters', async () => {
  test.setTimeout(120_000)
  const accounts = await authed.get(`/api/v1/live/accounts?businessId=${businessId}`, { headers: authHeaders(user) })
  expect(accounts.ok(), 'accounts picker returns 200').toBeTruthy()
  expect(Array.isArray(await accounts.json()), 'accounts picker returns an array').toBeTruthy()

  const created = await authed.post('/api/v1/live/sessions', {
    headers: authHeaders(user),
    data: { title: `E2E live chat ${Date.now()}`, businessId },
  })
  expect(created.ok()).toBeTruthy()
  chatSessionId = (await created.json() as { id?: string }).id!
  expect(chatSessionId, 'chat session id').toBeTruthy()

  const base = Math.floor(Date.now() / 1000) - 20
  await seedChatMessage(chatSessionId, 'facebook', `e2e-fb-1-${base}`, 'Hello from Facebook', base)
  await seedChatMessage(chatSessionId, 'youtube', `e2e-yt-1-${base}`, 'Hello from YouTube', base + 1)
  await seedChatMessage(chatSessionId, 'tiktok', `e2e-tt-1-${base}`, 'Hello from TikTok', base + 2)
  await seedChatMessage(chatSessionId, 'facebook', `e2e-fb-2-${base}`, 'Second from Facebook', base + 3)

  const expectedPlatforms = ['facebook', 'youtube', 'tiktok', 'facebook']
  const emptyFilter = await chatHistory(chatSessionId)
  expect(emptyFilter.map(m => m.platform)).toEqual(expectedPlatforms)
  expect(emptyFilter.map(m => m.message)).toEqual(['Hello from Facebook', 'Hello from YouTube', 'Hello from TikTok', 'Second from Facebook'])

  for (const query of ['?platform=ALL', '?platform=all', '?platform=%20']) {
    const aggregated = await chatHistory(chatSessionId, query)
    expect(aggregated.map(m => m.platform), `aggregate ${query}`).toEqual(expectedPlatforms)
  }

  expect((await chatHistory(chatSessionId, '?platform=facebook')).map(m => m.message))
    .toEqual(['Hello from Facebook', 'Second from Facebook'])
  expect((await chatHistory(chatSessionId, '?platform=YouTube')).map(m => m.platform)).toEqual(['youtube'])
  expect(await chatHistory(chatSessionId, '?platform=unknown')).toHaveLength(0)
})

test('06 SSE stream aggregates all live platforms and filters by one platform', async () => {
  test.setTimeout(120_000)
  expect(chatSessionId, 'run the history test first').toBeTruthy()

  const all = await readSseMessages(`/api/v1/live/sessions/${chatSessionId}/chat?platform=ALL`, 4)
  expect(all.map(m => m.platform)).toEqual(['facebook', 'youtube', 'tiktok', 'facebook'])

  const facebook = await readSseMessages(`/api/v1/live/sessions/${chatSessionId}/chat?platform=facebook`, 2)
  expect(facebook.map(m => m.platform)).toEqual(['facebook', 'facebook'])

  const ended = await authed.post(`/api/v1/live/sessions/${chatSessionId}/end`, { headers: authHeaders(user) })
  expect(ended.ok(), 'chat session ended').toBeTruthy()
})

test('07 destination endpoints validate input, reject ended sessions and never expose stored keys', async () => {
  test.setTimeout(120_000)
  const endedDestination = await authed.post(`/api/v1/live/sessions/${chatSessionId}/destinations`, {
    headers: authHeaders(user),
    data: { platform: 'custom', rtmpUrl: 'rtmps://example.test/live', streamKey: 'e2e-secret' },
  })
  expect(endedDestination.status(), 'ended session rejects new destinations').toBe(409)

  const missingYoutube = await authed.post(`/api/v1/live/sessions/${chatSessionId}/youtube/live-video`, {
    headers: authHeaders(user),
    data: {},
  })
  expect(missingYoutube.status(), 'youtube route validates socialAccountId').toBe(400)

  const missingTiktok = await authed.post(`/api/v1/live/sessions/${chatSessionId}/tiktok/live-video`, {
    headers: authHeaders(user),
    data: {},
  })
  expect(missingTiktok.status(), 'tiktok route validates socialAccountId').toBe(400)

  const created = await authed.post('/api/v1/live/sessions', {
    headers: authHeaders(user),
    data: { title: `E2E live destinations ${Date.now()}`, businessId },
  })
  expect(created.ok()).toBeTruthy()
  const sessionId = (await created.json() as { id?: string }).id!
  const added = await authed.post(`/api/v1/live/sessions/${sessionId}/destinations`, {
    headers: authHeaders(user),
    data: { platform: 'custom', rtmpUrl: 'rtmps://example.test/live', streamKey: 'e2e-secret-key', accountName: 'Custom RTMPS' },
  })
  expect(added.ok(), 'custom destination added').toBeTruthy()
  const addedBody = await added.json() as { destination?: Record<string, unknown>, ingest?: { streamKey?: string } }
  expect(addedBody.ingest?.streamKey, 'ingest returned once').toBe('e2e-secret-key')
  expect(addedBody.destination?.streamKeyEncrypted, 'encrypted stream key omitted').toBeUndefined()

  const list = await authed.get(`/api/v1/live/sessions/${sessionId}/destinations`, { headers: authHeaders(user) })
  expect(list.ok()).toBeTruthy()
  const destinations = await list.json() as Array<Record<string, unknown>>
  expect(destinations).toHaveLength(1)
  expect(JSON.stringify(destinations), 'stored stream key never listed').not.toContain('e2e-secret-key')
  expect(destinations[0]?.streamKeyEncrypted).toBeUndefined()

  const destinationId = String(destinations[0]?.id)
  const removed = await authed.delete(`/api/v1/live/sessions/${sessionId}/destinations/${destinationId}`, { headers: authHeaders(user) })
  expect(removed.ok(), 'destination removed').toBeTruthy()
  const after = await authed.get(`/api/v1/live/sessions/${sessionId}/destinations`, { headers: authHeaders(user) })
  expect(await after.json()).toHaveLength(0)
  await authed.post(`/api/v1/live/sessions/${sessionId}/end`, { headers: authHeaders(user) })
})