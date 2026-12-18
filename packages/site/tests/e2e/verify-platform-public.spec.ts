import { test, expect } from '@playwright/test'
import { waitForHydration } from './helpers/e2e-utils'


const BASE = 'http://localhost:3000'
const EVIDENCE = '../../.cursor/skills/verify-magicsync/evidence/platform-public'

test('01 the marketing home renders', async ({ page }) => {
  test.setTimeout(300_000)
  const { mkdirSync } = await import('node:fs')
  mkdirSync(EVIDENCE, { recursive: true })

  const res = await page.goto(`${BASE}/`)
  expect(res?.status(), 'home answers').toBeLessThan(400)
  await waitForHydration(page)

  await expect(page.locator('h1').first()).toBeVisible({ timeout: 60_000 })
  await page.screenshot({ path: `${EVIDENCE}/01-marketing-home.png` })
})

test('02 the blog lists posts and one post renders', async ({ page }) => {
  test.setTimeout(300_000)
  await page.goto(`${BASE}/blog`)
  await waitForHydration(page)
  await page.waitForTimeout(1500)

  await expect(page.locator('h1').first()).toBeVisible({ timeout: 60_000 })
  await page.screenshot({ path: `${EVIDENCE}/02-blog-list.png` })

  const postLink = page.locator('a[href^="/blogs/"]').first()
  await expect(postLink).toBeVisible({ timeout: 30_000 })
  const href = await postLink.getAttribute('href')
  expect(href, 'a blog post link exists').toBeTruthy()

  await postLink.click()
  await page.waitForURL(/\/blogs\/.+/, { timeout: 60_000 })
  await waitForHydration(page)
  await page.waitForTimeout(1500)

  await expect(page.locator('h1').first()).toBeVisible({ timeout: 30_000 })
  await page.screenshot({ path: `${EVIDENCE}/03-blog-post.png` })
})

test('03 /ui-preview renders the component gallery', async ({ page }) => {
  test.setTimeout(300_000)
  await page.goto(`${BASE}/ui-preview`)
  await waitForHydration(page)

  await expect(page.locator('body')).toContainText(/component|preview/i, { timeout: 60_000 })
  await page.screenshot({ path: `${EVIDENCE}/04-ui-preview.png` })
})