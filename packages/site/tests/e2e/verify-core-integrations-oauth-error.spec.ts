import { test, expect } from '@playwright/test'
import { createTestUser, loginWith, createActiveBusiness, waitForHydration } from './helpers/e2e-utils'

test.setTimeout(300000)

test('integrations shows oauth error toast and clears query param', async ({ page, playwright }) => {
  const authed = await playwright.request.newContext({ baseURL: 'http://localhost:3000' })
  const user = await createTestUser(authed)
  await loginWith(page, user)
  await createActiveBusiness(authed, user)

  await page.goto('/app/integrations?error=email_does_not_match')
  await waitForHydration(page)

  await expect(page.getByText(/different email/i).first()).toBeVisible({ timeout: 30000 })
  await expect(page).toHaveURL(/\/app\/integrations$/)
})
