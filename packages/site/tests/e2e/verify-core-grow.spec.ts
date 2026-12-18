import { test, expect } from '@playwright/test'
import { createTestUser, loginWith, createActiveBusiness, waitForHydration } from './helpers/e2e-utils'

test.setTimeout(300000)

test('grow page loads for a throwaway user', async ({ page, playwright }) => {
  const authed = await playwright.request.newContext({ baseURL: 'http://localhost:3000' })
  const user = await createTestUser(authed)
  await loginWith(page, user)
  await createActiveBusiness(authed, user)

  await page.goto('/app/grow')
  await waitForHydration(page)

  await expect(page).toHaveURL(/\/app\/grow$/)
  await expect(page.locator('main')).toBeVisible()
})
