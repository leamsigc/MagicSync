import { test, expect, type APIRequestContext } from '@playwright/test'
import { captureRouteAction } from './helpers/route-screenshots'
import {
  createTestUser,
  createActiveBusiness,
  loginWith,
  blockHeavyAssets,
  waitForHydration,
  type TestUser,
} from './helpers/e2e-utils'


let authed: APIRequestContext
let user: TestUser

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(300000)
  authed = await playwright.request.newContext({ baseURL: 'http://localhost:3000' })
  user = await createTestUser(authed)
  await createActiveBusiness(authed, user, 'Templates E2E Business')
})

const collections: Array<{ path: string, title: string }> = [
  { path: '/app/templates', title: 'My Templates' },
  { path: '/app/templates/chat', title: 'Chat Templates' },
  { path: '/app/templates/email', title: 'Email Templates' },
  { path: '/app/templates/images', title: 'My Designs' },
  { path: '/app/templates/variables', title: 'Variable Templates' },
]

for (const collection of collections) {
  test(`renders ${collection.path}`, async ({ page }) => {
    test.setTimeout(300000)
    await blockHeavyAssets(page)
    await loginWith(page, user)
    await page.goto(collection.path)
    await waitForHydration(page)

    await expect(page.getByRole('heading', { name: collection.title, exact: true }).first()).toBeVisible({ timeout: 20000 })
    if (collection.path === '/app/templates') {
      await captureRouteAction(page, { route: collection.path, action: 'page' })
    }
  })
}

test('the email collection opens the create form', async ({ page }) => {
  test.setTimeout(300000)
  await blockHeavyAssets(page)
  await loginWith(page, user)
  await page.goto('/app/templates/email')
  await waitForHydration(page)

  await page.getByRole('button', { name: 'Create Email Template' }).first().click({ timeout: 20000 })
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible({ timeout: 20000 })
  await expect(dialog.getByText('Create Template').first()).toBeVisible()
  await expect(dialog.getByLabel('Title')).toBeVisible()
})
