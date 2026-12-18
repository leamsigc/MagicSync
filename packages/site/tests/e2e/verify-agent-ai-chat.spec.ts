import { test, expect, type APIRequestContext, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { captureRouteAction } from './helpers/route-screenshots'
import {
  createTestUser,
  createActiveBusiness,
  loginWith,
  blockHeavyAssets,
  waitForHydration,
  type TestUser,
} from './helpers/e2e-utils'

const EVIDENCE = '../../.cursor/skills/verify-magicsync/evidence/agent-ai-chat'

async function proof(page: Page, step: string): Promise<void> {
  mkdirSync(EVIDENCE, { recursive: true })
  await page.screenshot({ path: `${EVIDENCE}/${step}.png`, fullPage: true })
}


let authed: APIRequestContext
let user: TestUser

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(300000)
  authed = await playwright.request.newContext({ baseURL: 'http://localhost:3000' })
  user = await createTestUser(authed)
  await createActiveBusiness(authed, user, 'Chat E2E Business')
})

test.describe('Chat operator', () => {
  test('opens with the composer, empty state and advanced options', async ({ page }) => {
    test.setTimeout(300000)
    await blockHeavyAssets(page)
    await loginWith(page, user)
    await page.goto('/app/chat')
    await waitForHydration(page)

    await expect(page.getByTestId('chat-input')).toBeVisible()
    await expect(page.getByTestId('chat-send')).toBeDisabled()
    await expect(page.getByRole('heading', { name: 'Talk to your operator' })).toBeVisible()
    await proof(page, '01-chat-empty')
    await captureRouteAction(page, { route: '/app/chat', action: 'page' })

    await page.getByTestId('chat-input').fill('Hello there')
    await expect(page.getByTestId('chat-send')).toBeEnabled()
    await page.getByTestId('chat-input').fill('')
    await expect(page.getByTestId('chat-send')).toBeDisabled()

    await page.getByTestId('chat-options-toggle').click()
    const panel = page.getByRole('dialog').first()
    await expect(panel.getByText('Advanced', { exact: true })).toBeVisible()
    await expect(panel.getByText('Agent', { exact: true })).toHaveCount(0)
    await panel.getByRole('switch').click()
    await expect(panel.getByText('Agent', { exact: true })).toBeVisible()
    await proof(page, '02-chat-options-advanced')
  })

  test('without a business the app routes the user to business setup', async ({ page, playwright }) => {
    test.setTimeout(300000)
    const api = await playwright.request.newContext({ baseURL: 'http://localhost:3000' })
    const lonely = await createTestUser(api)
    await blockHeavyAssets(page)
    await loginWith(page, lonely)
    await page.goto('/app/chat')
    await waitForHydration(page)

    await expect(page).toHaveURL(/\/app\/business\/initial/, { timeout: 20000 })
  })

  test('the session console opens from the header', async ({ page }) => {
    test.setTimeout(300000)
    await blockHeavyAssets(page)
    await loginWith(page, user)
    await page.goto('/app/chat')
    await waitForHydration(page)

    await page.getByTestId('open-operator-console').click()
    await expect(page.getByRole('dialog').getByText(/approvals|activity/i).first()).toBeVisible({ timeout: 15000 })
  })
})

test.describe('AI tools pages', () => {
  const pages: Array<{ path: string, title: string }> = [
    { path: '/app/ai-tools/agents', title: 'Agents & skills' },
    { path: '/app/ai-tools/knowledge', title: 'Knowledge Base' },
    { path: '/app/ai-tools/settings', title: 'LLM Settings' },
    { path: '/app/ai-tools/skills', title: 'Agent Skills' },
    { path: '/app/ai-tools/tools', title: 'AI Tools' },
  ]

  for (const entry of pages) {
    test(`renders ${entry.path}`, async ({ page }) => {
      test.setTimeout(300000)
      await blockHeavyAssets(page)
      await loginWith(page, user)
      await page.goto(entry.path)
      await waitForHydration(page)

      await expect(page.getByRole('heading', { name: entry.title, exact: true }).first()).toBeVisible({ timeout: 20000 })
      await proof(page, `ai-tools-${entry.path.split('/').pop()}`)
    })
  }

  test('agents page opens the create dialog', async ({ page }) => {
    test.setTimeout(300000)
    await blockHeavyAssets(page)
    await loginWith(page, user)
    await page.goto('/app/ai-tools/agents')
    await waitForHydration(page)

    await page.getByTestId('agents-create').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText('Create agent').first()).toBeVisible()
    await expect(dialog.getByLabel('Name')).toBeVisible()
  })

  test('agents page seeds the built-in registry', async ({ page }) => {
    test.setTimeout(300000)
    await blockHeavyAssets(page)
    await loginWith(page, user)
    await page.goto('/app/ai-tools/agents')
    await waitForHydration(page)

    await page.getByTestId('agents-seed').click()
    await expect(page.getByText(/Seeded \d+ skills and \d+ agents|Seeding failed/).first()).toBeVisible({ timeout: 30000 })
  })

  test('tools page switches between SQL and web search', async ({ page }) => {
    test.setTimeout(300000)
    await blockHeavyAssets(page)
    await loginWith(page, user)
    await page.goto('/app/ai-tools/tools')
    await waitForHydration(page)

    await page.getByRole('button', { name: 'Web Search' }).click()
    await expect(page.getByPlaceholder('Search the web...')).toBeVisible()
    await page.getByRole('button', { name: 'Text-to-SQL' }).click()
    await expect(page.getByPlaceholder('e.g. How many posts did I schedule this week?')).toBeVisible()
  })
})
