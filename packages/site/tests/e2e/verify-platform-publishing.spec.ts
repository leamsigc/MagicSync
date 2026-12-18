import { test, expect, type APIRequestContext } from '@playwright/test'
import { authHeaders, createActiveBusiness, createTestUser, loginWith, waitForHydration, type TestUser } from './helpers/e2e-utils'


const BASE = 'http://localhost:3000'
const EVIDENCE = '../../.cursor/skills/verify-magicsync/evidence/platform-publishing'

let authed: APIRequestContext
let user: TestUser
let businessId: string

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(180_000)
  authed = await playwright.request.newContext({ baseURL: BASE })
  user = await createTestUser(authed)
  const business = await createActiveBusiness(authed, user, 'Platform Publishing E2E')
  businessId = business.id
})

test.describe.configure({ mode: 'serial' })

test('01 /app/business/[id]/publishing redirects into the workspace hub', async ({ page }) => {
  test.setTimeout(300_000)
  const { mkdirSync } = await import('node:fs')
  mkdirSync(EVIDENCE, { recursive: true })

  await loginWith(page, user)
  await page.goto(`${BASE}/app/business/${businessId}/publishing`)
  await waitForHydration(page)
  await page.waitForURL(new RegExp(`/app/business/${businessId}/content/publishing`), { timeout: 60_000 })
  await page.waitForTimeout(3000)

  await page.screenshot({ path: `${EVIDENCE}/01-publishing-hub.png` })
  const body = await page.locator('body').innerText()
  expect(body.length, 'hub rendered real content').toBeGreaterThan(50)
  expect(body).not.toMatch(/Internal Server Error|Application error/i)
})

test('02 the publishing hub lists connections and jobs without acting', async ({ page }) => {
  test.setTimeout(300_000)
  await loginWith(page, user)
  await page.goto(`${BASE}/app/business/${businessId}/content/publishing`)
  await waitForHydration(page)
  await page.waitForTimeout(3000)

  await page.screenshot({ path: `${EVIDENCE}/02-publishing-empty.png` })
  const body = await page.locator('body').innerText()
  expect(body).not.toMatch(/Internal Server Error|Application error/i)

  const res = await authed.get(`/api/v1/publishing/jobs?businessId=${businessId}`, {
    headers: authHeaders(user),
  })
  expect(res.ok(), 'publishing jobs readable').toBeTruthy()
})

test('03 /app/business/[id]/publish renders the destination wizard, untouched', async ({ page }) => {
  test.setTimeout(300_000)
  await loginWith(page, user)
  await page.goto(`${BASE}/app/business/${businessId}/publish`)
  await waitForHydration(page)
  await page.waitForTimeout(3000)

  await page.screenshot({ path: `${EVIDENCE}/03-publish-wizard.png` })
  const body = await page.locator('body').innerText()
  expect(body).not.toMatch(/Internal Server Error|Application error/i)
  expect(body.length, 'wizard rendered real content').toBeGreaterThan(50)
})