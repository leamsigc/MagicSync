import { test, expect, type APIRequestContext } from '@playwright/test'
import { createClient } from '@libsql/client'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createTestUser, createActiveBusiness, createTestAccount, type TestBusiness } from './helpers/e2e-utils'

function db() {
  const envPath = fileURLToPath(new URL('../../../../.env', import.meta.url))
  const env = readFileSync(envPath, 'utf8')
  const read = (key: string) => env.match(new RegExp(`^${key}=(.*)$`, 'm'))![1]!.trim()
  return createClient({ url: read('NUXT_TURSO_DATABASE_URL'), authToken: read('NUXT_TURSO_AUTH_TOKEN') })
}

test.setTimeout(300000)

test.describe('Dashboard regression: large raw_payload history', () => {
  let authed: APIRequestContext
  let business: TestBusiness
  let accountId: string

  test.beforeAll(async ({ playwright }) => {
    authed = await playwright.request.newContext({ baseURL: 'http://localhost:3000' })
    const user = await createTestUser(authed)
    business = await createActiveBusiness(authed, user)
    const account = await createTestAccount(user.id, business.id)
    accountId = account.id

    const client = db()
    const bigPicture = `data:image/png;base64,${'A'.repeat(600_000)}`
    const now = Math.floor(Date.now() / 1000)

    for (let i = 0; i < 20; i++) {
      const day = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10)
      const id = `e2e-big-${Date.now()}-${i}-${Math.floor(Math.random() * 1000)}`
      await client.execute({
        sql: `INSERT INTO account_metrics (id, social_account_id, platform, snapshot_date, followers, following, posts, engagement, raw_payload, source, status, collected_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', 'success', ?)`,
        args: [
          id,
          accountId,
          'twitter',
          day,
          100 + i,
          10,
          5 + i,
          JSON.stringify({ likes: 2, comments: 1, shares: 0, total: 3 }),
          JSON.stringify({ username: 'E2E Big Payload', picture: bigPicture, growth: { followers: { absolute: 1, percentage: 1 } } }),
          now - i * 86_400,
        ],
      })
    }
  })

  test('GET /api/v1/stats/dashboard returns 200 with summary for large raw_payload history', async () => {
    const res = await authed.get(`/api/v1/stats/dashboard?businessId=${business.id}&days=30`)
    expect(res.status(), await res.text()).toBe(200)

    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.data).toBeTruthy()
    expect(body.data.summary).toBeTruthy()
    expect(typeof body.data.summary.postsLast30Days).toBe('number')
    expect(typeof body.data.summary.totalFollowers).toBe('number')
    expect(typeof body.data.summary.totalEngagement).toBe('number')
    expect(typeof body.data.summary.totalPosts).toBe('number')

    expect(Array.isArray(body.data.platformGraphs)).toBe(true)
    expect(body.data.platformGraphs.length).toBeGreaterThan(0)
    const graph = body.data.platformGraphs[0]
    expect(graph.platform).toBe('twitter')
    expect(Array.isArray(graph.labels)).toBe(true)
    expect(graph.labels.length).toBeGreaterThan(0)
    expect(Array.isArray(body.data.freshness)).toBe(true)
  })
})
