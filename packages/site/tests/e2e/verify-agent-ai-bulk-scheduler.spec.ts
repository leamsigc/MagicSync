import { test, expect, type APIRequestContext } from '@playwright/test'
import { captureRouteAction } from './helpers/route-screenshots'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import {
  createTestUser,
  createActiveBusiness,
  createTestAccount,
  loginWith,
  blockHeavyAssets,
  waitForHydration,
  type TestUser,
} from './helpers/e2e-utils'


let authed: APIRequestContext
let user: TestUser

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), 'bulk-scheduler/fixtures')

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(300000)
  authed = await playwright.request.newContext({ baseURL: 'http://localhost:3000' })
  user = await createTestUser(authed)
  const business = await createActiveBusiness(authed, user, 'Bulk Scheduler E2E Business')
  await createTestAccount(user.id, business.id)
})

test.describe('Bulk scheduler', () => {
  test('the hub renders both entry points', async ({ page }) => {
    test.setTimeout(300000)
    await blockHeavyAssets(page)
    await loginWith(page, user)
    await page.goto('/app/bulk-scheduler')
    await waitForHydration(page)

    await expect(page.getByRole('heading', { name: 'Bulk Scheduler' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'CSV Import' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Bulk Generate' })).toBeVisible()

    await page.getByRole('link', { name: 'Import from CSV' }).click()
    await expect(page).toHaveURL(/bulk-scheduler\/csv-import/)
    await expect(page.getByRole('heading', { name: 'Upload CSV File' })).toBeVisible()
  })

  test('a CSV file previews its rows without importing them', async ({ page }) => {
    test.setTimeout(300000)
    await blockHeavyAssets(page)
    await loginWith(page, user)
    await page.goto('/app/bulk-scheduler/csv-import')
    await waitForHydration(page)

    await page.locator('input[type="file"]').setInputFiles(join(fixturesDir, 'sample.csv'))
    await expect(page.getByRole('heading', { name: 'Preview & Edit' })).toBeVisible({ timeout: 20000 })
    await expect(page.getByRole('heading', { name: 'Scheduling Settings' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Import & Schedule' })).toBeDisabled()
  })

  test('the generator form gates Generate Posts on template, rows and platform', async ({ page }) => {
    test.setTimeout(300000)
    await blockHeavyAssets(page)
    await loginWith(page, user)
    await page.goto('/app/bulk-scheduler/generate')
    await waitForHydration(page)

    await expect(page.getByRole('heading', { name: 'Bulk Generate' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Generate Posts' })).toBeDisabled()
    await expect(page.getByText('Skip weekends')).toBeVisible()
    await expect(page.getByText('Ready to post:')).toBeVisible()
    await captureRouteAction(page, { route: '/app/bulk-scheduler/generate', action: 'page' })
  })
})
