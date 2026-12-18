import { test, expect } from '@playwright/test'
import { createTestUser, loginWith, createActiveBusiness, waitForHydration } from './helpers/e2e-utils'

test.setTimeout(300000)

test('inbox shows empty states across tabs', async ({ page, playwright }) => {
  const authed = await playwright.request.newContext({ baseURL: 'http://localhost:3000' })
  const user = await createTestUser(authed)
  await loginWith(page, user)
  await createActiveBusiness(authed, user)

  await page.goto('/app/inbox')
  await waitForHydration(page)

  await expect(page.getByRole('heading', { name: 'Inbox', exact: true })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Comments' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Messages' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Notifications' })).toBeVisible()
  await expect(page.getByText('No items in your inbox')).toBeVisible()

  const inboxRes = await authed.get('/api/v1/inbox')
  expect(inboxRes.status()).toBe(200)
  const inboxBody = await inboxRes.json()
  expect(Array.isArray(inboxBody.data.items)).toBe(true)
  expect(inboxBody.data.items.length).toBe(0)

  const countRes = await authed.get('/api/v1/inbox/count')
  expect(countRes.status()).toBe(200)

  await page.getByRole('button', { name: 'Show unread' }).click()
  await expect(page.getByRole('button', { name: 'Show all' })).toBeVisible()

  await page.getByRole('tab', { name: 'Messages' }).click()
  await expect(page.getByText('No Facebook pages connected')).toBeVisible()

  await page.getByRole('tab', { name: 'Notifications' }).click()
  await expect(page.getByText('No items in your inbox')).toBeVisible()
})
