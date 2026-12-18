import { test, expect, type APIRequestContext, type Page } from '@playwright/test'
import { createClient, type Client } from '@libsql/client'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { authHeaders, createActiveBusiness, createTestUser, loginWith, waitForHydration, type TestUser } from './helpers/e2e-utils'
import { captureRouteAction } from './helpers/route-screenshots'


const BASE = 'http://localhost:3000'
const EVIDENCE = '../../.cursor/skills/verify-magicsync/evidence/platform-auth'

let dbClient: Client | null = null

function db(): Client {
  if (!dbClient) {
    const envPath = fileURLToPath(new URL('../../../../.env', import.meta.url))
    const env = readFileSync(envPath, 'utf8')
    const read = (key: string): string => env.match(new RegExp(`^${key}=(.*)$`, 'm'))![1]!.trim()
    dbClient = createClient({ url: read('NUXT_TURSO_DATABASE_URL'), authToken: read('NUXT_TURSO_AUTH_TOKEN') })
  }
  return dbClient
}

function stamp(): string {
  return `${Date.now()}${Math.floor(Math.random() * 1000)}`
}

/**
 * The origin/referer headers are load-bearing: better-auth's CSRF check only
 * fires when the request carries a cookie, and Playwright request contexts
 * persist cookies from earlier sign-ins made through the same context. A
 * context that already signed someone in (e.g. the shared `authed` after
 * beforeAll's createTestUser) would otherwise 403 with MISSING_OR_NULL_ORIGIN.
 */
async function signUpVerified(request: APIRequestContext, email: string, password: string): Promise<TestUser> {
  const hdrs = { origin: BASE, referer: `${BASE}/login` }
  const signUp = await request.post('/api/auth/sign-up/email', {
    data: { name: 'Verify Platform', firstName: 'Verify', lastName: 'Platform', email, password },
    headers: hdrs,
  })
  if (!signUp.ok()) throw new Error(`Signup failed (${signUp.status()}): ${await signUp.text()}`)
  const { user: created } = await signUp.json()
  await db().execute({ sql: 'UPDATE user SET email_verified = 1 WHERE id = ?', args: [created.id] })
  const signIn = await request.post('/api/auth/sign-in/email', { data: { email, password }, headers: hdrs })
  if (!signIn.ok()) throw new Error(`Signin failed (${signIn.status()}): ${await signIn.text()}`)
  const setCookie = signIn.headersArray().find(h => h.name.toLowerCase() === 'set-cookie')
  if (!setCookie) throw new Error('No session cookie returned from sign-in')
  const raw = setCookie.value.split(';')[0]
  const eq = raw.indexOf('=')
  return {
    id: created.id,
    email,
    password,
    firstName: 'Verify',
    lastName: 'Platform',
    sessionCookie: { name: raw.slice(0, eq), value: raw.slice(eq + 1) },
  }
}

async function waitForUserRow(page: Page, email: string) {
  let rows: { rows: Array<Record<string | symbol>> } | null = null
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(1500)
    rows = await db().execute({
      sql: 'SELECT id, email, email_verified FROM user WHERE email = ?',
      args: [email],
    })
    if (rows.rows.length > 0) break
  }
  return rows
}

async function waitForApiSignIn(request: APIRequestContext, email: string, password: string) {
  let status = 0
  let body = ''
  for (let i = 0; i < 10; i++) {
    const signIn = await request.post('/api/auth/sign-in/email', {
      data: { email, password },
      headers: { origin: BASE, referer: `${BASE}/login` },
    })
    status = signIn.status()
    body = await signIn.text()
    if (signIn.ok()) break
    await new Promise(r => setTimeout(r, 4000))
  }
  return { status, body }
}

let authed: APIRequestContext
let user: TestUser
let business: { id: string, name: string }

const ui = {
  email: '',
  password: '',
  userId: '',
}

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(180_000)
  authed = await playwright.request.newContext({ baseURL: BASE })
  user = await createTestUser(authed)
  business = await createActiveBusiness(authed, user, 'Platform Auth E2E')
})

test.describe.configure({ mode: 'serial' })

test('01 register through the real UI form creates a real account', async ({ page }) => {
  test.setTimeout(300_000)
  const { mkdirSync } = await import('node:fs')
  mkdirSync(EVIDENCE, { recursive: true })

  const s = stamp()
  ui.email = `e2e-ui-${s}@test.magicsync.dev`
  ui.password = `TestPass${s}!aA1`

  await page.goto(`${BASE}/register`)
  await waitForHydration(page)
  await page.getByLabel('First name', { exact: true }).fill('Verify')
  await page.getByLabel('Last name', { exact: true }).fill('Platform')
  await page.getByLabel('Email', { exact: true }).fill(ui.email)
  await page.getByLabel('Password', { exact: true }).fill(ui.password)
  await page.getByLabel('Confirm password', { exact: true }).fill(ui.password)
  await page.screenshot({ path: `${EVIDENCE}/01-register-form-filled.png` })

  await page.locator('form button[type="submit"]').first().click()
  const rows = await waitForUserRow(page, ui.email)
  expect(rows!.rows.length, 'registered user row').toBe(1)
  ui.userId = String(rows!.rows[0].id)
  await page.screenshot({ path: `${EVIDENCE}/02-register-after-submit.png` })

  await db().execute({ sql: 'UPDATE user SET email_verified = 1 WHERE id = ?', args: [ui.userId] })
})

test('02 login form renders and its OAuth-only gate holds (API sign-in still works)', async ({ page, playwright }) => {
  test.setTimeout(300_000)
  expect(ui.userId, 'run the register test first').toBeTruthy()

  await page.goto(`${BASE}/login`)
  await waitForHydration(page)
  await page.getByLabel('Email', { exact: true }).fill(ui.email)
  await page.getByLabel('Password', { exact: true }).fill(ui.password)
  await page.screenshot({ path: `${EVIDENCE}/03-login-form-filled.png` })

  await page.locator('form button[type="submit"]').first().click()
  await expect(page.locator('body')).toContainText(/Coming Soon/i, { timeout: 15_000 })
  await page.screenshot({ path: `${EVIDENCE}/04-login-coming-soon-gate.png` })

  const cookies = await page.context().cookies()
  const session = cookies.find(c => c.name === 'better-auth.session_token')
  expect(session, 'gated form issues no session').toBeFalsy()
  expect(page.url(), 'still on the login page').toContain('/login')

  // The poll runs in a throwaway context, NOT `authed`: signing the UI user in
  // through `authed` would overwrite its cookie jar (better-auth reuses the
  // same cookie name), and every later API call in this spec would silently
  // authenticate as the wrong user. Origin/referer headers are load-bearing
  // for raw /api/auth POSTs (better-auth's CSRF check 403s with
  // MISSING_OR_NULL_ORIGIN without them).
  const poller = await playwright.request.newContext({ baseURL: BASE })
  const { status: signInStatus, body: signInBody } = await waitForApiSignIn(poller, ui.email, ui.password)
  await poller.dispose()
  expect(signInStatus, `API sign-in for the UI-registered user: ${signInBody.slice(0, 300)}`).toBe(200)
})

test('03 /app/profile renders the merged profile + account view', async ({ page }) => {
  test.setTimeout(300_000)
  await loginWith(page, user)
  await page.goto(`${BASE}/app/profile`)
  await waitForHydration(page)

  await expect(page.getByRole('heading', { level: 1 }).first()).toContainText(user.firstName, { timeout: 30_000 })
  await expect(page.locator('body')).toContainText(user.email)
  await page.screenshot({ path: `${EVIDENCE}/05-profile-header.png` })

  for (const tab of ['Profile', 'Account', 'Linked accounts', 'AI model', 'Danger zone']) {
    await expect(page.getByRole('tab', { name: tab }).or(page.getByRole('button', { name: tab })).first(), `tab ${tab}`).toBeVisible()
  }

  await expect(page.locator('a[href="/app/keys"]').first()).toBeVisible()
  await expect(page.locator('a[href="/app/notifications"]').first()).toBeVisible()
})

test('04 /app/keys creates and deletes a real API key', async ({ page }) => {
  test.setTimeout(300_000)
  await loginWith(page, user)
  await page.goto(`${BASE}/app/keys`)
  await waitForHydration(page)

  const createButton = page.getByRole('button', { name: 'Create API Key' }).first()
  await expect(createButton).toBeVisible({ timeout: 60_000 })
  await page.screenshot({ path: `${EVIDENCE}/06-keys-page.png` })
  await captureRouteAction(page, { route: '/app/keys', action: 'page' })

  const keyName = `e2e-key-${stamp()}`
  await createButton.click()
  const nameInput = page.getByPlaceholder('Enter a name for this API key')
  await expect(nameInput).toBeVisible({ timeout: 15_000 })
  await nameInput.fill(keyName)
  await page.screenshot({ path: `${EVIDENCE}/07-keys-create-dialog.png` })

  await page.getByRole('button', { name: 'Create', exact: true }).last().click()
  await page.waitForTimeout(3000)
  await page.screenshot({ path: `${EVIDENCE}/08-keys-after-create.png` })

  const closeButton = page.getByRole('button', { name: 'Close' })
  if (await closeButton.first().isVisible().catch(() => false)) {
    await closeButton.first().click()
  }

  const list = await authed.get(`/api/v1/api-keys?businessId=${business.id}`, {
    headers: authHeaders(user),
  })
  expect(list.ok(), `api-keys list returned ${list.status()}`).toBeTruthy()
  const body = await list.json() as { apiKeys: Array<{ name: string, id?: string }> }
  const created = body.apiKeys.find(k => k.name === keyName)
  expect(created, `key ${keyName} visible in API list`).toBeTruthy()

  if (created?.id) {
    const del = await authed.delete('/api/v1/api-keys', {
      headers: authHeaders(user),
      data: { businessId: business.id, keyId: created.id },
    })
    expect(del.ok(), `API key deletion returned ${del.status()}`).toBeTruthy()
  }
})

test('05 /app/notifications preference switch persists through the API', async ({ page }) => {
  test.setTimeout(300_000)
  await loginWith(page, user)
  await page.goto(`${BASE}/app/notifications`)
  await waitForHydration(page)

  await page.getByRole('button', { name: 'Preferences' }).click()
  await page.waitForTimeout(1000)
  await expect(page.getByRole('switch').first()).toBeVisible({ timeout: 30_000 })
  const switchCount = await page.getByRole('switch').count()
  expect(switchCount, 'seven events x two channels').toBe(14)
  await page.screenshot({ path: `${EVIDENCE}/09-notifications-preferences.png` })

  const first = page.getByRole('switch').first()
  const wasChecked = (await first.getAttribute('aria-checked')) === 'true'
  await first.click()
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `${EVIDENCE}/10-notifications-toggled.png` })

  const res = await authed.get('/api/v1/notifications/preferences', {
    headers: authHeaders(user),
  })
  expect(res.ok(), `preferences returned ${res.status()}`).toBeTruthy()
  const body = await res.json() as { data: Array<{ event: string, inApp: boolean, customized: boolean }> }
  const firstRow = body.data[0]
  expect(firstRow.customized, 'first event customized').toBeTruthy()
  expect(firstRow.inApp, 'first event inApp flipped').toBe(!wasChecked)

  await first.click()
  await page.waitForTimeout(1000)
})

test('06 /accept-invitation accepts a real team invitation', async ({ page }) => {
  test.setTimeout(300_000)
  const s = stamp()
  const inviteeEmail = `e2e-invitee-${s}@test.magicsync.dev`
  const inviteePassword = `TestPass${s}!aA1`

  const invite = await authed.post(`/api/v1/business/${business.id}/invite`, {
    headers: authHeaders(user),
    data: { emails: [inviteeEmail], role: 'member' },
  })
  expect(invite.ok(), `invite accepted by API (${invite.status()})`).toBeTruthy()
  const inviteBody = await invite.json() as { invitations: Array<{ id: string, email: string }> }
  const invitation = inviteBody.invitations.find(i => i.email === inviteeEmail)
  expect(invitation, 'invitation row returned').toBeTruthy()

  const invitee = await signUpVerified(authed, inviteeEmail, inviteePassword)

  const context = await page.context().browser()!.newContext()
  const inviteePage = await context.newPage()
  await context.addCookies([{
    ...invitee.sessionCookie,
    domain: 'localhost',
    path: '/',
  }])

  await inviteePage.goto(`${BASE}/accept-invitation?id=${invitation!.id}`)
  await waitForHydration(inviteePage)

  let sawSuccess = false
  for (let i = 0; i < 40 && !sawSuccess; i++) {
    if (await inviteePage.getByText('Welcome to the Team').isVisible()) {
      sawSuccess = true
      await inviteePage.screenshot({ path: `${EVIDENCE}/11-accept-invitation-success.png` })
      await captureRouteAction(inviteePage, {
        route: '/accept-invitation',
        action: 'accepted',
        fullPage: false,
        settleMs: 0,
      })
    }
    else {
      await inviteePage.waitForTimeout(250)
    }
  }

  await inviteePage.waitForURL(/\/app\/business/, { timeout: 60_000 })
  await expect(inviteePage.getByRole('heading', { name: business.name }).first())
    .toBeVisible({ timeout: 30_000 })
  await inviteePage.screenshot({ path: `${EVIDENCE}/11-accept-invitation-landed.png` })

  const members = await db().execute({
    sql: 'SELECT role FROM member WHERE user_id = ?',
    args: [invitee.id],
  })
  expect(members.rows.length, 'member row created').toBeGreaterThanOrEqual(1)

  await context.close()
})