import { test, expect } from '@playwright/test'
import { createTestUser, loginWith, createActiveBusiness, createTestAccount, waitForHydration } from './helpers/e2e-utils'

test.setTimeout(300000)

test('create post as draft only and see it in list', async ({ page, playwright }) => {
  const authed = await playwright.request.newContext({ baseURL: 'http://localhost:3000' })
  const user = await createTestUser(authed)
  await loginWith(page, user)
  const business = await createActiveBusiness(authed, user)
  const account = await createTestAccount(user.id, business.id)

  const content = `e2e draft ${Date.now()}`

  await page.goto('/app/posts/new')
  await waitForHydration(page)

  await expect(page.getByRole('heading', { name: 'Create New Post' })).toBeVisible({ timeout: 60000 })
  await expect(page.getByRole('button', { name: 'Save Draft' })).toBeDisabled()

  await page.getByRole('textbox', { name: "What's on your mind?" }).fill(content)

  const twitterChip = page.locator('button:has(.logos\\:twitter), [class*="logos:twitter"]').first()
  await twitterChip.click()

  const saveDraft = page.getByRole('button', { name: 'Save Draft' })
  await expect(saveDraft).toBeEnabled({ timeout: 15000 })

  await saveDraft.click()
  await page.waitForURL('**/app/posts', { timeout: 60000 })

  await expect(page.getByText(content).first()).toBeVisible({ timeout: 30000 })

  const postsRes = await authed.get(`/api/v1/posts?businessId=${business.id}`)
  expect(postsRes.ok()).toBeTruthy()
  const postsBody = await postsRes.json()
  const created = postsBody.data.find((p: any) => p.content === content)
  expect(created).toBeTruthy()
  expect(created.status).not.toBe('published')
})
