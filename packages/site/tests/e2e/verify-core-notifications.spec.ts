import { test, expect } from '@playwright/test'
import { createTestUser, loginWith, createActiveBusiness, waitForHydration } from './helpers/e2e-utils'

test.setTimeout(300000)

test('notifications page shows preferences and persists a toggle', async ({ page, playwright }) => {
  const authed = await playwright.request.newContext({ baseURL: 'http://localhost:3000' })
  const user = await createTestUser(authed)
  await loginWith(page, user)
  await createActiveBusiness(authed, user)

  await page.goto('/app/notifications')
  await waitForHydration(page)

  await expect(page.getByRole('heading', { name: 'Notifications', exact: true })).toBeVisible()
  await expect(page.getByRole('switch')).toHaveCount(0)

  await page.getByRole('button', { name: 'Preferences' }).click()
  await expect(page.getByRole('heading', { name: 'Notification preferences' })).toBeVisible()
  await expect(page.getByRole('switch')).toHaveCount(14)

  const firstSwitch = page.getByRole('switch').first()
  await expect(firstSwitch).toBeChecked()
  await firstSwitch.click()
  await expect(firstSwitch).not.toBeChecked()

  const prefs = await authed.get('/api/v1/notifications/preferences')
  expect(prefs.ok()).toBeTruthy()
  const body = await prefs.json()
  expect(Array.isArray(body.data)).toBe(true)
  expect(body.data.length).toBe(7)
  expect(body.data[0].customized).toBe(true)

  await page.getByRole('tab', { name: 'Unread' }).click()
  await expect(page.getByRole('tab', { name: 'Unread' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText("You're all caught up! No new notifications.")).toBeVisible()
})
