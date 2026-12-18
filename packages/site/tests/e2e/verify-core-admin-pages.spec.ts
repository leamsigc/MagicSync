import { test, expect } from '@playwright/test'
import { createTestUser, loginWith, createActiveBusiness, promoteToAdmin, waitForHydration } from './helpers/e2e-utils'

test.setTimeout(300000)

test('admin pages load for a throwaway promoted admin', async ({ page, playwright }) => {
  const authed = await playwright.request.newContext({ baseURL: 'http://localhost:3000' })
  const user = await createTestUser(authed)
  await promoteToAdmin(authed, user)
  await loginWith(page, user)
  await createActiveBusiness(authed, user)

  const routes = [
    '/app/admin',
    '/app/admin/users',
    '/app/admin/businesses',
    '/app/admin/posts',
    '/app/admin/audit',
  ]

  for (const route of routes) {
    await page.goto(route)
    await waitForHydration(page)
    await expect(page).toHaveURL(new RegExp(`${route}$`))
    await expect(page.locator('main')).toBeVisible()
  }
})
