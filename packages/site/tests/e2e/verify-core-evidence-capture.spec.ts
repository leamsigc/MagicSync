import { test, expect } from '@playwright/test'
import { createTestUser, loginWith, createActiveBusiness, promoteToAdmin, waitForHydration } from './helpers/e2e-utils'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const evidence = (slug: string, name: string) => path.resolve(here, `../../../../.cursor/skills/verify-magicsync/evidence/${slug}/${name}`)

test.setTimeout(300000)

test('capture evidence for core routes (no publishing)', async ({ page, playwright }) => {
  const authed = await playwright.request.newContext({ baseURL: 'http://localhost:3000' })
  const user = await createTestUser(authed)
  await promoteToAdmin(authed, user)
  await loginWith(page, user)
  await createActiveBusiness(authed, user)

  await page.goto('/app')
  await waitForHydration(page)
  await page.getByRole('heading', { name: 'Platform Performance' }).waitFor({ timeout: 60000 })
  await page.screenshot({ path: evidence('dashboard', '01-dashboard.png'), fullPage: true })

  await page.goto('/app/integrations?error=email_does_not_match')
  await waitForHydration(page)
  await page.getByText(/different email/i).first().waitFor({ timeout: 30000 })
  await page.screenshot({ path: evidence('integrations-oauth-error', '01-oauth-error-toast.png'), fullPage: true })

  await page.goto('/app/inbox')
  await waitForHydration(page)
  await page.getByRole('heading', { name: 'Inbox', exact: true }).waitFor({ timeout: 30000 })
  await page.screenshot({ path: evidence('inbox', '01-inbox-comments.png'), fullPage: true })

  await page.goto('/app/notifications')
  await waitForHydration(page)
  await page.getByRole('heading', { name: 'Notifications', exact: true }).waitFor({ timeout: 30000 })
  await page.screenshot({ path: evidence('notifications', '01-notifications.png'), fullPage: true })
  await page.getByRole('button', { name: 'Preferences' }).click()
  await page.getByRole('heading', { name: 'Notification preferences' }).waitFor({ timeout: 15000 })
  await page.screenshot({ path: evidence('notifications', '02-preferences-open.png'), fullPage: true })

  await page.goto('/app/auto-reply')
  await waitForHydration(page)
  await page.getByRole('heading', { name: 'Auto-Reply' }).waitFor({ timeout: 30000 })
  await page.screenshot({ path: evidence('auto-reply-campaigns', '01-list.png'), fullPage: true })

  await page.goto('/app/posts/auto-repost')
  await waitForHydration(page)
  await page.getByRole('heading', { name: 'Auto-Repost' }).waitFor({ timeout: 30000 })
  await page.screenshot({ path: evidence('auto-repost', '01-page.png'), fullPage: true })

  await page.goto('/app/calendar/week/2026-10-15')
  await waitForHydration(page)
  await page.screenshot({ path: evidence('calendar', '01-week.png'), fullPage: true })

  await page.goto('/app/grow')
  await waitForHydration(page)
  await page.screenshot({ path: evidence('grow', '01-grow.png'), fullPage: true })

  await page.goto('/app/admin')
  await waitForHydration(page)
  await page.screenshot({ path: evidence('admin', '01-admin.png'), fullPage: true })
})
