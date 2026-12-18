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
  type TestBusiness,
} from './helpers/e2e-utils'

const EVIDENCE = '../../.cursor/skills/verify-magicsync/evidence/agent-ai-content'

async function proof(page: Page, step: string): Promise<void> {
  mkdirSync(EVIDENCE, { recursive: true })
  await page.screenshot({ path: `${EVIDENCE}/${step}.png`, fullPage: true })
}


let authed: APIRequestContext
let user: TestUser
let business: TestBusiness

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(300000)
  authed = await playwright.request.newContext({ baseURL: 'http://localhost:3000' })
  user = await createTestUser(authed)
  business = await createActiveBusiness(authed, user, 'Content Board E2E Business')
})

const CARD_TITLE = 'Reusable coffee cup packaging'

test.describe('Content board', () => {
  test('creates, edits, refuses an illegal move and deletes a card', async ({ page }) => {
    test.setTimeout(300000)
    await blockHeavyAssets(page)
    await loginWith(page, user)
    await page.goto(`/app/business/${business.id}/content`)
    await waitForHydration(page)

    await expect(page.getByTestId('content-board')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Content', exact: true })).toBeVisible()
    await expect(page.getByTestId('board-count-planned')).toHaveText('0')
    await captureRouteAction(page, { route: '/app/business/:id/content', action: 'page' })

    await page.getByTestId('new-card').click()
    await page.getByTestId('card-create-title').fill(CARD_TITLE)
    await page.getByTestId('card-create-save').click()
    await expect(page.getByTestId('board-count-planned')).toHaveText('1', { timeout: 15000 })

    await page.reload()
    await waitForHydration(page)
    const planned = page.getByTestId('board-column-planned')
    await expect(page.getByTestId('board-count-planned')).toHaveText('1')
    await expect(planned.getByRole('button', { name: CARD_TITLE })).toBeVisible()
    await proof(page, '01-board-with-card')

    await planned.getByRole('button', { name: 'Card actions' }).click()
    await page.getByRole('menuitem', { name: 'Edit title and brief' }).click()
    await page.getByTestId('card-edit-title').fill(`${CARD_TITLE} v2`)
    await page.getByTestId('card-edit-save').click()
    // The first content/update request compiles the route on demand.
    await expect(page.getByTestId('card-edit-modal')).toBeHidden({ timeout: 30000 })
    await page.reload()
    await waitForHydration(page)
    await expect(page.getByTestId('board-column-planned').getByRole('button', { name: `${CARD_TITLE} v2` })).toBeVisible()

    const moveRequests: string[] = []
    page.on('request', (request) => {
      if (request.url().includes('/api/v1/content/move')) moveRequests.push(request.url())
    })
    await page.getByTestId('board-column-planned').locator('[data-testid^="board-card-"]').first()
      .dragTo(page.getByTestId('board-dropzone-approved'))
    await page.waitForTimeout(500)
    expect(moveRequests).toHaveLength(0)
    await expect(page.getByTestId('board-column-planned').getByText(CARD_TITLE)).toBeVisible()
    await proof(page, '02-illegal-move')
    await expect(page.getByTestId('board-count-planned')).toHaveText('1')

    await page.getByTestId('board-column-planned').getByRole('button', { name: 'Card actions' }).click()
    await page.getByRole('menuitem', { name: 'Delete card' }).click()
    await page.getByTestId('card-delete-confirm').click()
    await expect(page.getByTestId('board-count-planned')).toHaveText('0', { timeout: 15000 })
  })
})

test.describe('Playbook and corpus workspace tabs', () => {
  test('the legacy playbook route redirects into the workspace tab', async ({ page }) => {
    test.setTimeout(300000)
    await blockHeavyAssets(page)
    await loginWith(page, user)
    await page.goto(`/app/business/${business.id}/playbook`)
    await waitForHydration(page)

    await expect(page).toHaveURL(new RegExp(`/app/business/${business.id}/content/playbook`))
    await expect(page.getByRole('button', { name: 'Answer questions' })).toBeVisible({ timeout: 20000 })
    await proof(page, '03-playbook-tab')
  })

  test('the legacy corpus route redirects into the workspace tab', async ({ page }) => {
    test.setTimeout(300000)
    await blockHeavyAssets(page)
    await loginWith(page, user)
    await page.goto(`/app/business/${business.id}/corpus`)
    await waitForHydration(page)

    await expect(page).toHaveURL(new RegExp(`/app/business/${business.id}/content/corpus`))
    await expect(page.getByTestId('corpus-readiness')).toBeVisible({ timeout: 20000 })
    await proof(page, '04-corpus-tab')
  })
})
