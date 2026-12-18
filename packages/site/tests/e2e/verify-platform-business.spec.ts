import { test, expect, type APIRequestContext } from '@playwright/test'
import { authHeaders, createTestUser, loginWith, waitForHydration, type TestUser } from './helpers/e2e-utils'


const BASE = 'http://localhost:3000'
const EVIDENCE = '../../.cursor/skills/verify-magicsync/evidence/platform-business'

let authed: APIRequestContext
let user: TestUser
const RUN = `probe-${Date.now()}`
const BIZ = `Probe Business ${RUN}`

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(180_000)
  authed = await playwright.request.newContext({ baseURL: BASE })
  user = await createTestUser(authed)
})

test.describe.configure({ mode: 'serial' })

test('01 brand-new account is gated to /app/business/initial', async ({ page }) => {
  test.setTimeout(300_000)
  const { mkdirSync } = await import('node:fs')
  mkdirSync(EVIDENCE, { recursive: true })

  await loginWith(page, user)
  await page.goto(`${BASE}/app`)
  await waitForHydration(page)
  await page.waitForURL(/\/app\/business\/initial/, { timeout: 60_000 })

  await expect(page.getByRole('heading', { name: /Organization Management/i }).first())
    .toBeVisible({ timeout: 60_000 })
  await page.screenshot({ path: `${EVIDENCE}/01-gated.png` })
})

test('02 the wizard saves a business and lands on integrations', async ({ page }) => {
  test.setTimeout(300_000)
  await loginWith(page, user)
  await page.goto(`${BASE}/app/business/initial`)
  await waitForHydration(page)

  await page.locator('[data-test="add-business-button"]').first().click()
  await expect(page.locator('[data-test="step-one"]')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('heading', { name: 'Create New Project' }).first())
    .toBeVisible({ timeout: 15_000 })
  await page.screenshot({ path: `${EVIDENCE}/02-step-one-extraction.png` })

  await page.getByRole('button', { name: 'Skip AI Extraction' }).click()

  await expect(page.getByRole('button', { name: 'Save Business' })).toBeVisible({ timeout: 15_000 })
  await page.getByLabel('Business Name').fill(BIZ)
  await page.getByLabel('Phone').fill('+15550001111')
  await page.getByLabel('Address').fill('1 Test Street')
  await page.getByLabel('Website').fill('https://e2e.test')
  await page.getByLabel('Category').fill('software')
  await page.getByLabel('Description').fill('Business created by the verify-platform business drive')
  await page.screenshot({ path: `${EVIDENCE}/03-manual-form.png` })

  await page.getByRole('button', { name: /save business|create business/i }).click()
  await page.waitForURL('**/app/integrations', { timeout: 120_000 })
  await waitForHydration(page)
  await expect(page.locator('body')).toContainText(/Connect your social media accounts/i, { timeout: 30_000 })
  await page.screenshot({ path: `${EVIDENCE}/04-after-save.png` })

  const res = await authed.get('/api/v1/business', {
    headers: authHeaders(user),
  })
  expect(res.ok(), `business list returned ${res.status()}`).toBeTruthy()
  const body = await res.json() as { data: Array<{ name: string }> }
  expect(body.data.some(b => b.name === BIZ), `business ${BIZ} in API list`).toBeTruthy()
})

test('03 the saved business unlocks the app and shows in the directory', async ({ page }) => {
  test.setTimeout(300_000)
  await loginWith(page, user)
  await page.goto(`${BASE}/app`)
  await waitForHydration(page)
  await page.waitForTimeout(3000)
  expect(page.url(), 'dashboard reachable').toContain('/app')
  expect(page.url()).not.toContain('/business/initial')
  await page.screenshot({ path: `${EVIDENCE}/05-unlocked.png` })

  await page.goto(`${BASE}/app/business`)
  await waitForHydration(page)
  await expect(page.locator('body')).toContainText(BIZ, { timeout: 60_000 })
  await page.screenshot({ path: `${EVIDENCE}/06-business-directory.png` })
})

test('04 /app/business/[id]/edit redirects into the workspace hub', async ({ page, request }) => {
  test.setTimeout(300_000)
  await loginWith(page, user)

  const res = await request.get('/api/v1/business', {
    headers: authHeaders(user),
  })
  expect(res.ok(), `business list returned ${res.status()}`).toBeTruthy()
  const body = await res.json() as { data: Array<{ id: string, name: string }> }
  const target = body.data.find(b => b.name === BIZ)
  expect(target, 'business to edit').toBeTruthy()

  await page.goto(`${BASE}/app/business/${target!.id}/edit`)
  await waitForHydration(page)
  await page.waitForURL(new RegExp(`/app/business/${target!.id}/content/edit`), { timeout: 60_000 })
  await page.waitForTimeout(2000)
  await page.screenshot({ path: `${EVIDENCE}/07-edit-hub.png` })

  const hubText = await page.locator('body').innerText()
  expect(hubText).not.toMatch(/Internal Server Error|Application error/i)
  await expect(page.getByLabel('Business Name').first()).toHaveValue(BIZ, { timeout: 30_000 })
})