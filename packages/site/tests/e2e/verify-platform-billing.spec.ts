import { test, expect, type APIRequestContext } from '@playwright/test'
import { authHeaders, createActiveBusiness, createTestUser, loginWith, waitForHydration, type TestUser } from './helpers/e2e-utils'


const BASE = 'http://localhost:3000'
const EVIDENCE = '../../.cursor/skills/verify-magicsync/evidence/platform-billing'

let authed: APIRequestContext
let user: TestUser

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(180_000)
  authed = await playwright.request.newContext({ baseURL: BASE })
  user = await createTestUser(authed)
  await createActiveBusiness(authed, user, 'Platform Billing E2E')
})

test.describe.configure({ mode: 'serial' })

test('01 the overview API reports billing unconfigured', async () => {
  test.setTimeout(300_000)
  const { mkdirSync } = await import('node:fs')
  mkdirSync(EVIDENCE, { recursive: true })

  const res = await authed.get('/api/v1/billing/overview', {
    headers: authHeaders(user),
  })
  expect(res.ok(), 'billing overview reachable').toBeTruthy()
  const body = await res.json() as { configured: boolean, subscription: unknown }
  expect(body.configured, 'no Stripe keys on this deployment').toBe(false)
})

test('02 /app/billing renders the unconfigured safe state', async ({ page }) => {
  test.setTimeout(300_000)
  await loginWith(page, user)
  await page.goto(`${BASE}/app/billing`)
  await waitForHydration(page)

  await expect(page.getByRole('heading', { level: 1 }).first())
    .toContainText(/Billing/i, { timeout: 60_000 })
  await page.waitForTimeout(2000)
  await page.screenshot({ path: `${EVIDENCE}/01-billing-plan-tab.png` })

  await expect(page.locator('body'))
    .toContainText(/Billing is not configured|not configured/i, { timeout: 30_000 })

  await expect(page.locator('body')).toContainText(/Free|No active|current/i, { timeout: 15_000 })
})

test('03 all three billing tabs switch without a Stripe hand-off', async ({ page }) => {
  test.setTimeout(300_000)
  await loginWith(page, user)
  await page.goto(`${BASE}/app/billing`)
  await waitForHydration(page)
  await page.waitForTimeout(2000)

  await page.getByRole('tab', { name: 'Payment' }).click()
  await page.waitForTimeout(1000)
  await page.screenshot({ path: `${EVIDENCE}/02-billing-payment-tab.png` })
  expect(page.url(), 'still on the billing page, no Stripe redirect').toContain('/app/billing')

  await page.getByRole('tab', { name: 'Invoices' }).click()
  await page.waitForTimeout(1000)
  await page.screenshot({ path: `${EVIDENCE}/03-billing-invoices-tab.png` })
  expect(page.url(), 'still on the billing page').toContain('/app/billing')

  await page.getByRole('tab', { name: 'Plan' }).click()
  await page.waitForTimeout(1000)
  await expect(page.getByRole('button', { name: 'Unavailable' }).first())
    .toBeDisabled({ timeout: 15_000 })
  const unavailableCount = await page.getByRole('button', { name: 'Unavailable' }).count()
  expect(unavailableCount, 'every plan card carries the disabled CTA').toBeGreaterThanOrEqual(3)
  await page.screenshot({ path: `${EVIDENCE}/04-billing-plan-disabled-ctas.png` })
  expect(page.url(), 'still on the billing page, no Stripe redirect').toContain('/app/billing')
})