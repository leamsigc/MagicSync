import type { Page } from '@playwright/test'
import { test, expect, mockThreads } from './fixtures'
import { createTestUser, createActiveBusiness, createTestAccount, loginWith, blockHeavyAssets, waitForHydration, type TestUser } from './helpers/e2e-utils'

let user: TestUser

test.beforeAll(async ({ request }) => {
  test.setTimeout(120000)
  user = await createTestUser(request)
  const business = await createActiveBusiness(request, user)
  await createTestAccount(user.id, business.id)
})

function sseLine(payload: Record<string, unknown>): string {
  return `data: ${JSON.stringify(payload)}\n\n`
}

function toolTurn(callId: string, toolName: string, result: unknown, args: Record<string, unknown> = {}): string {
  return (
    sseLine({ type: 'tool.started', id: `started-${callId}`, toolCallId: callId, toolName, args })
    + sseLine({ type: 'tool.finished', id: `finished-${callId}`, toolCallId: callId, toolName, isError: false, result: JSON.stringify(result) })
  )
}

const CAROUSEL_RESULT = {
  slides: [
    { id: 's1', headline: 'Hook your scrollers', body: 'First slide body' },
    { id: 's2', headline: 'Keep them watching', body: 'Second slide body' },
  ],
  caption: 'Post this carousel today',
  research: { brief: 'Carousel angles that convert', citations: [{ label: 'Trend report' }], sourcesUsed: 1 },
  artifactId: 'artifact-1',
  version: 1,
  platform: 'instagram',
}

const FIVE_TOOL_RUN = (
  sseLine({ type: 'message.started', id: 'm:1', sessionId: 'run-card-session' })
  + toolTurn('c1', 'research_topic', { brief: 'Roofing angles that convert', results: [{ title: 'Angle one', text: 'Details here' }] })
  + toolTurn('c2', 'write_post', { caption: 'Fresh roof, fresh start' }, { platforms: ['twitter'] })
  + toolTurn('c3', 'board_add_cards', { cards: [{ id: 'card-1', title: 'Roof idea', brief: 'Fix it', state: 'idea' }] })
  + toolTurn('c4', 'create_carousel', CAROUSEL_RESULT)
  + toolTurn('c5', 'schedule_post', { status: 'queued' })
  + sseLine({ type: 'text.delta', id: 'm:2', delta: 'Done. ' })
  + sseLine({ type: 'message.completed', id: 'm:3', sessionId: 'run-card-session', threadId: 'new-thread-id', content: 'Done.' })
)

const FOUR_TOOL_RUN = (
  sseLine({ type: 'message.started', id: 'm:1', sessionId: 'run-card-session' })
  + toolTurn('c1', 'research_topic', { brief: 'Roofing angles that convert', results: [{ title: 'Angle one', text: 'Details here' }] })
  + toolTurn('c2', 'write_post', { caption: 'Fresh roof, fresh start' }, { platforms: ['twitter'] })
  + toolTurn('c3', 'board_add_cards', { cards: [{ id: 'card-1', title: 'Roof idea', brief: 'Fix it', state: 'idea' }] })
  + toolTurn('c5', 'schedule_post', { status: 'queued' })
  + sseLine({ type: 'text.delta', id: 'm:2', delta: 'Done. ' })
  + sseLine({ type: 'message.completed', id: 'm:3', sessionId: 'run-card-session', threadId: 'new-thread-id', content: 'Done.' })
)

async function mockRun(page: Page, body: string): Promise<void> {
  await page.route('**/api/v1/agent/chat', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      headers: { 'X-Thread-Id': 'new-thread-id' },
      body,
    })
  })
}

async function sendRun(page: Page): Promise<void> {
  const chatInput = page.getByTestId('chat-input')
  await chatInput.fill('Show me the roofing plan')
  await chatInput.press('Enter')
}

test.describe('RunCard - one card per run (T23)', () => {
  test('renders exactly one card with the carousel workflow and typed sections', async ({ page }) => {
    await blockHeavyAssets(page)
    await loginWith(page, user)
    await mockThreads(page, [])
    await mockRun(page, FIVE_TOOL_RUN)
    await page.goto('/app/chat')
    await waitForHydration(page)
    await sendRun(page)

    const card = page.getByTestId('run-card')
    await expect(card).toHaveCount(1, { timeout: 15000 })

    await expect(card.getByTestId('run-step')).toHaveCount(0)

    await expect(card.getByTestId('run-section').filter({ has: page.getByText('Roofing angles that convert') })).toHaveCount(1)
    await expect(card.getByText('Fresh roof, fresh start')).toBeVisible()
    await expect(card.getByText('Roof idea')).toBeVisible()
    await expect(card.getByText('Hook your scrollers')).toBeVisible()
    await expect(card.getByText('Keep them watching')).toBeVisible()

    await expect(card.getByRole('button', { name: /approve & schedule/i })).toBeVisible()
  })

  test('renders a real-status rail for a run without a carousel', async ({ page }) => {
    await blockHeavyAssets(page)
    await loginWith(page, user)
    await mockThreads(page, [])
    await mockRun(page, FOUR_TOOL_RUN)
    await page.goto('/app/chat')
    await waitForHydration(page)
    await sendRun(page)

    const card = page.getByTestId('run-card')
    await expect(card).toHaveCount(1, { timeout: 15000 })

    const steps = card.getByTestId('run-step')
    await expect(steps).toHaveCount(4)
    await expect(steps.filter({ hasText: 'Research topic' })).toHaveCount(1)
    await expect(steps.filter({ hasText: 'Write post' })).toHaveCount(1)
  })

  test('matches the compact workflow card in dark and light', async ({ page }) => {
    await blockHeavyAssets(page)
    await loginWith(page, user)
    await mockThreads(page, [])
    await mockRun(page, FIVE_TOOL_RUN)
    await page.goto('/app/chat')
    await waitForHydration(page)
    await sendRun(page)

    const card = page.getByTestId('run-card')
    await expect(card).toHaveCount(1, { timeout: 15000 })
    await expect(card.getByText('Hook your scrollers')).toBeVisible()
    await card.scrollIntoViewIfNeeded()
    await page.screenshot({ path: 'test-results/runcard-dark.png', animations: 'disabled' })

    await page.emulateMedia({ colorScheme: 'light' })
    await card.scrollIntoViewIfNeeded()
    await page.screenshot({ path: 'test-results/runcard-light.png', animations: 'disabled' })
  })
})
