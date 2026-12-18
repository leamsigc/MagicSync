import { test, expect } from '@playwright/test'
import { createTestUser, loginWith, createActiveBusiness, waitForHydration } from './helpers/e2e-utils'

test.setTimeout(300000)

test('dashboard loads core UI for a throwaway user', async ({ page, playwright }) => {
  const authed = await playwright.request.newContext({ baseURL: 'http://localhost:3000' })
  const user = await createTestUser(authed)
  await loginWith(page, user)
  await createActiveBusiness(authed, user)

  await page.goto('/app')
  await waitForHydration(page)

  await expect(page.getByRole('heading', { name: 'Platform Performance' })).toBeVisible({ timeout: 60000 })
  await expect(page.locator('main')).toContainText('Total Posts')
  await expect(page.locator('main')).toContainText('Total Followers')
  await expect(page.locator('main')).toContainText('Total Engagement')
  await expect(page.getByRole('button', { name: 'Export CSV' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Refresh Stats' })).toBeVisible()
})
