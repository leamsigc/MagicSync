import { test, expect, type Page } from '@playwright/test'
import { createTestUser, createActiveBusiness, loginWith, blockHeavyAssets, waitForHydration, type TestUser } from '../helpers/e2e-utils'

function sse(events: Array<Record<string, unknown>>) {
  return events.map(e => `data: ${JSON.stringify(e)}\n\n`).join('')
}

async function mockBusinessAndThreads(page: Page) {
  await page.route('**/api/ai-tools/chat/threads', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([]),
    })
  })
}

let user: TestUser

test.beforeAll(async ({ request }) => {
  user = await createTestUser(request)
  await createActiveBusiness(request, user)
})

test.describe('Chat Messaging', () => {
  test.beforeEach(async ({ page }) => {
    await blockHeavyAssets(page)
    await loginWith(page, user)
    await mockBusinessAndThreads(page)
    await page.goto('/app/chat')
    await waitForHydration(page)
  })

  test('should send a message and display user message', async ({ page }) => {
    await page.route('**/api/v1/agent/chat', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: sse([
          { type: 'text.delta', id: 's:1', delta: 'Hello! ' },
          { type: 'message.completed', id: 's:2', sessionId: 'x', threadId: 't-1', content: 'Hello!' },
        ]),
      })
    })

    const chatInput = page.getByTestId('chat-input')
    await chatInput.fill('Hello AI')
    await chatInput.press('Enter')

    await expect(page.getByText('Hello AI').first()).toBeVisible()
  })

  test('should stream the assistant response after sending', async ({ page }) => {
    await page.route('**/api/v1/agent/chat', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: sse([
          { type: 'text.delta', id: 's:1', delta: 'Hi there! ' },
          { type: 'text.delta', id: 's:2', delta: 'How can I help?' },
          { type: 'message.completed', id: 's:3', sessionId: 'x', threadId: 't-1', content: 'Hi there! How can I help?' },
        ]),
      })
    })

    await page.getByTestId('chat-input').fill('Hello')
    await page.getByTestId('chat-input').press('Enter')

    await expect(page.getByText('Hi there! How can I help?')).toBeVisible({ timeout: 10000 })
  })

  test('should show the tool step badge when the agent uses a tool', async ({ page }) => {
    await page.route('**/api/v1/agent/chat', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: sse([
          { type: 'tool.started', id: 's:1', toolCallId: 'tool-1', toolName: 'execute_goal', args: {} },
          { type: 'tool.finished', id: 's:2', toolCallId: 'tool-1', toolName: 'execute_goal', isError: false, result: 'done' },
          { type: 'text.delta', id: 's:3', delta: 'Working on it.' },
          { type: 'message.completed', id: 's:4', sessionId: 'x', threadId: 't-1', content: 'Working on it.' },
        ]),
      })
    })

    await page.getByTestId('chat-input').fill('Help me get more customers.')
    await page.getByTestId('chat-input').press('Enter')

    await expect(page.getByText('Execute goal')).toBeVisible({ timeout: 10000 })
  })

  test('should surface API errors inside the conversation', async ({ page }) => {
    await page.route('**/api/v1/agent/chat', async (route) => {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Internal Server Error' }),
      })
    })

    await page.getByTestId('chat-input').fill('Test message')
    await page.getByTestId('chat-input').press('Enter')

    await expect(page.getByText('No response received. Please try again.')).toBeVisible({ timeout: 10000 })
  })

  test('should clear messages when starting a new chat', async ({ page }) => {
    await page.route('**/api/v1/agent/chat', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: sse([
          { type: 'text.delta', id: 's:1', delta: 'Response' },
          { type: 'message.completed', id: 's:2', sessionId: 'x', threadId: 't-1', content: 'Response' },
        ]),
      })
    })

    await page.getByTestId('chat-input').fill('Test')
    await page.getByTestId('chat-input').press('Enter')
    await expect(page.getByText('Response')).toBeVisible()

    await page.getByRole('button', { name: 'New chat' }).first().click()

    await expect(page.getByRole('heading', { name: 'Talk to your operator' })).toBeVisible()
    await expect(page.getByText('Response')).toHaveCount(0)
  })

  test('should send the morning review prompt from the header action', async ({ page }) => {
    await page.route('**/api/v1/agent/chat', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: sse([
          { type: 'text.delta', id: 's:1', delta: 'Morning review ready.' },
          { type: 'message.completed', id: 's:2', sessionId: 'x', threadId: 't-1', content: 'Morning review ready.' },
        ]),
      })
    })

    await page.getByTestId('operator-morning-review').click()

    await expect(page.getByText('Morning review ready.')).toBeVisible({ timeout: 10000 })
  })

  test('should send the selected agent, tools and skills with the message', async ({ page }) => {
    await page.route('**/api/v1/agent/capabilities?*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          agents: [{ name: 'writer', description: 'Writes drafts.', tools: ['write_post', 'retrieve'] }],
          tools: [
            { name: 'write_post', group: 'content', description: 'Draft a post.' },
            { name: 'retrieve', group: 'research', description: 'Search knowledge.' },
          ],
          skills: {
            bundled: [{ slug: 'content-writer', name: 'content-writer', description: 'Write posts.', scope: 'global' }],
            registered: [],
          },
        }),
      })
    })
    let requestBody: Record<string, unknown> | null = null
    await page.route('**/api/v1/agent/chat', async (route) => {
      requestBody = await route.request().postDataJSON() as Record<string, unknown>
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: sse([
          { type: 'text.delta', id: 's:1', delta: 'Draft ready.' },
          { type: 'message.completed', id: 's:2', sessionId: 'x', threadId: 't-1', content: 'Draft ready.' },
        ]),
      })
    })

    await page.goto('/app/chat')
    await waitForHydration(page)
    await expect(page.getByRole('heading', { name: 'Talk to your operator' })).toBeVisible()
    await page.getByTestId('chat-options-toggle').click()
    const panel = page.getByRole('dialog').first()
    await panel.getByRole('switch').click()
    await panel.getByRole('button', { name: /Auto \(recommended\)/ }).click()
    await page.getByRole('option', { name: 'Writer' }).click()
    await panel.getByRole('checkbox', { name: 'retrieve' }).click()
    await panel.getByRole('checkbox', { name: 'content-writer' }).click()
    await page.getByTestId('chat-input').fill('Write a tip.')
    await page.getByTestId('chat-input').press('Enter')
    await expect(page.getByText('Draft ready.')).toBeVisible({ timeout: 10000 })

    expect(requestBody).toMatchObject({
      agentName: 'writer',
      allowedTools: ['write_post'],
      skillSlugs: ['content-writer'],
    })
  })

  test('should expand a tool row to show its output', async ({ page }) => {
    await page.route('**/api/v1/agent/chat', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: sse([
          { type: 'tool.started', id: 's:1', toolCallId: 'tool-1', toolName: 'execute_goal', args: {} },
          { type: 'tool.finished', id: 's:2', toolCallId: 'tool-1', toolName: 'execute_goal', isError: false, result: 'goal-output-123' },
          { type: 'text.delta', id: 's:3', delta: 'Done.' },
          { type: 'message.completed', id: 's:4', sessionId: 'x', threadId: 't-1', content: 'Done.' },
        ]),
      })
    })

    await page.getByTestId('chat-input').fill('Help me get more customers.')
    await page.getByTestId('chat-input').press('Enter')
    await expect(page.getByText('Execute goal')).toBeVisible({ timeout: 10000 })

    await page.getByTestId('run-card').getByRole('button').first().click()
    await expect(page.getByText('goal-output-123')).toBeVisible()
  })
})
