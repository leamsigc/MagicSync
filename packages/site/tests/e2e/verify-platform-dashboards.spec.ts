import { test, expect, type APIRequestContext } from '@playwright/test'
import { createActiveBusiness, createTestUser, loginWith, waitForHydration, type TestUser } from './helpers/e2e-utils'


const BASE = 'http://localhost:3000'
const EVIDENCE = '../../.cursor/skills/verify-magicsync/evidence/platform-dashboards'

let authed: APIRequestContext
let user: TestUser

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(180_000)
  authed = await playwright.request.newContext({ baseURL: BASE })
  user = await createTestUser(authed)
  await createActiveBusiness(authed, user, 'Platform Dash E2E')
})

test.describe.configure({ mode: 'serial' })

test('01 /app/home renders the business picker', async ({ page }) => {
  test.setTimeout(300_000)
  const { mkdirSync } = await import('node:fs')
  mkdirSync(EVIDENCE, { recursive: true })

  await loginWith(page, user)
  await page.goto(`${BASE}/app/home`)
  await waitForHydration(page)

  await expect(page.locator('body')).toContainText(/Platform Dash E2E/, { timeout: 60_000 })
  await expect(page.locator('[data-test="add-business-button"]').first()).toBeVisible({ timeout: 30_000 })
  await page.screenshot({ path: `${EVIDENCE}/01-home-business-picker.png` })
})

test('02 /app/toolbox lists the tool registry by category', async ({ page }) => {
  test.setTimeout(300_000)
  await loginWith(page, user)
  await page.goto(`${BASE}/app/toolbox`)
  await waitForHydration(page)

  await expect(page.getByRole('heading', { name: /toolbox|tools/i }).first())
    .toBeVisible({ timeout: 60_000 })
  await page.waitForTimeout(1500)

  const cardLinks = page.locator('a[href^="/tools/"], a[href^="/app/tools/"]')
    .filter({ hasNot: page.locator('nav') })
  const count = await cardLinks.count()
  expect(count, 'tool cards link to tool routes').toBeGreaterThanOrEqual(5)
  await expect(page.locator('a[href="/tools/carousel-creator"]').first())
    .toBeVisible({ timeout: 15_000 })
  await page.screenshot({ path: `${EVIDENCE}/02-toolbox.png`, fullPage: false })
})

test('03 /app/post/video wizard advances from content input to script editor', async ({ page }) => {
  test.setTimeout(300_000)
  await loginWith(page, user)
  await page.goto(`${BASE}/app/post/video`)
  await waitForHydration(page)

  await expect(page.getByRole('heading', { name: /Create Video Post/i }).first())
    .toBeVisible({ timeout: 60_000 })

  const generate = page.getByRole('button', { name: /Generate Script/i })
  await expect(generate).toBeDisabled({ timeout: 15_000 })

  const topic = page.getByPlaceholder(/Describe your video topic/i)
  await expect(topic).toBeVisible({ timeout: 15_000 })
  await topic.fill(`How ${Date.now()} to verify a video wizard end to end`)
  await page.screenshot({ path: `${EVIDENCE}/03-video-step1-filled.png` })

  await expect(generate).toBeEnabled()
  await generate.click()

  await expect(page.getByRole('heading', { name: /Refine your script/i }))
    .toBeVisible({ timeout: 30_000 })
  await page.screenshot({ path: `${EVIDENCE}/04-video-step2-script.png` })

})