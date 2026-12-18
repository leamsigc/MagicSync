import { test, expect, type APIRequestContext } from '@playwright/test'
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
  await createActiveBusiness(authed, user, 'Tools E2E Business')
})

async function open(page: import('@playwright/test').Page, path: string): Promise<void> {
  await blockHeavyAssets(page)
  await loginWith(page, user)
  await page.goto(path)
  await waitForHydration(page)
}

test.describe('Content repurpose', () => {
  test('takes long-form content and offers platform + tone controls', async ({ page }) => {
    test.setTimeout(300000)
    await open(page, '/app/tools/content-split')

    await expect(page.getByRole('heading', { name: 'AI Content Repurpose' })).toBeVisible()
    const editor = page.getByPlaceholder('Paste your blog post, article, or any long-form content here...')
    await editor.fill('A long blog post about coffee roasting.')
    await expect(editor).toHaveValue(/coffee roasting/)
    await expect(page.getByText('Select Platforms')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Generate Content' })).toBeVisible()
  })
})

test.describe('Text to speech', () => {
  test('accepts text and lists voices while model assets are blocked', async ({ page }) => {
    test.setTimeout(300000)
    await open(page, '/app/tools/text-to-speech')

    await expect(page.getByRole('heading', { name: 'Text to Speech' })).toBeVisible()
    const textarea = page.locator('textarea').first()
    await textarea.fill('Hello from the verification run')
    await expect(textarea).toBeEnabled()
    await expect(page.getByRole('button', { name: /male|female/i }).first()).toBeVisible()
  })
})

test.describe('Growth strategy', () => {
  test('hub, builder and data views render', async ({ page }) => {
    test.setTimeout(300000)
    await open(page, '/app/tools/growth-stratergy')
    await expect(page.getByRole('heading', { name: 'Growth Strategy' })).toBeVisible()

    await page.goto('/app/tools/growth-stratergy/create')
    await waitForHydration(page)
    await expect(page.getByRole('heading', { name: 'Content Pipeline' })).toBeVisible()

    await page.goto('/app/tools/growth-stratergy/data')
    await waitForHydration(page)
    await expect(page.getByRole('heading', { name: 'Data Beats Opinion' })).toBeVisible()
  })
})

test.describe('Video cropper', () => {
  test('offers an upload drop zone before a project exists', async ({ page }) => {
    test.setTimeout(300000)
    await open(page, '/app/tools/video-cropper')

    await expect(page.locator('input[type="file"]').first()).toBeAttached({ timeout: 20000 })
    await expect(page.locator('body')).toContainText(/video|upload|drag/i)
  })
})
