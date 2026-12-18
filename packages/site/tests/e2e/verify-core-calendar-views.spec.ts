import { test, expect } from '@playwright/test'
import { createTestUser, loginWith, createActiveBusiness, waitForHydration } from './helpers/e2e-utils'

test.setTimeout(300000)

test('calendar day/week/month views load for an authenticated user', async ({ page, playwright }) => {
  const authed = await playwright.request.newContext({ baseURL: 'http://localhost:3000' })
  const user = await createTestUser(authed)
  await loginWith(page, user)
  await createActiveBusiness(authed, user)

  const date = '2026-10-15'

  await page.goto(`/app/calendar/day/${date}`)
  await waitForHydration(page)
  await expect(page).toHaveURL(new RegExp(`/app/calendar/day/${date}`))
  await expect(page.locator('body')).toContainText(/Calendar|October|Oct|2026/i)

  await page.goto(`/app/calendar/week/${date}`)
  await waitForHydration(page)
  await expect(page).toHaveURL(new RegExp(`/app/calendar/week/${date}`))

  await page.goto(`/app/calendar/month/${date}`)
  await waitForHydration(page)
  await expect(page).toHaveURL(new RegExp(`/app/calendar/month/${date}`))
})
