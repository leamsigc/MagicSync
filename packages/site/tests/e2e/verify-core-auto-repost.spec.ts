import { test, expect } from '@playwright/test'
import { createTestUser, loginWith, createActiveBusiness, createTestAccount, waitForHydration } from './helpers/e2e-utils'

test.setTimeout(300000)

test('auto-repost page loads rule, saves config, and persists', async ({ page, playwright }) => {
  const authed = await playwright.request.newContext({ baseURL: 'http://localhost:3000' })
  const user = await createTestUser(authed)
  await loginWith(page, user)
  const business = await createActiveBusiness(authed, user)
  const account = await createTestAccount(user.id, business.id)

  const created = await authed.post('/api/v1/posts', {
    data: {
      businessId: business.id,
      content: 'auto-repost seed',
      targetPlatforms: [account.id],
      status: 'draft',
    },
  })
  expect(created.ok(), await created.text()).toBeTruthy()
  const body = await created.json()
  const postId = body.data.id as string

  await page.goto(`/app/posts/auto-repost?postId=${postId}`)
  await waitForHydration(page)

  await expect(page.getByRole('heading', { name: 'Auto-Repost' })).toBeVisible()
  await expect(page.getByRole('switch')).toHaveCount(1)
  await expect(page.locator('input[type="number"]')).toHaveCount(2)

  await page.getByRole('switch').click()
  await page.locator('input[type="number"]').first().fill('48')
  await page.locator('input[type="number"]').nth(1).fill('5')
  await page.getByRole('button', { name: /save configuration/i }).click()
  await expect(page.getByText('Configuration saved successfully', { exact: true })).toBeVisible({ timeout: 15000 })

  const configRes = await authed.get(`/api/v1/posts/auto-repost/${postId}/config`)
  expect(configRes.status()).toBe(200)
  const configBody = await configRes.json()
  expect(configBody.config.enabled).toBe(true)
  expect(configBody.config.intervalHours).toBe(48)
  expect(configBody.config.maxReposts).toBe(5)
})
