import { test, expect } from '@playwright/test'
import { createTestUser, loginWith, createActiveBusiness, createTestInstagramAccount, waitForHydration } from './helpers/e2e-utils'

test.setTimeout(300000)

test('auto-reply list, dialog presets and matcher work', async ({ page, playwright }) => {
  const authed = await playwright.request.newContext({ baseURL: 'http://localhost:3000' })
  const user = await createTestUser(authed)
  await loginWith(page, user)
  const business = await createActiveBusiness(authed, user)
  await createTestInstagramAccount(user.id, business.id)

  await page.goto('/app/auto-reply')
  await waitForHydration(page)

  await expect(page.getByRole('heading', { name: 'Auto-Reply' })).toBeVisible()
  await page.getByRole('button', { name: 'New campaign' }).click()

  const dialog = page.getByRole('dialog').filter({ hasText: 'New campaign' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Link magnet' })).toBeVisible()

  await dialog.getByRole('button', { name: 'Link magnet' }).click()
  await expect(dialog.getByLabel('Keywords')).toHaveValue('LINK, INFO')

  await dialog.getByLabel('Try your keyword').fill('LINK please!')
  await dialog.getByRole('button', { name: 'Test', exact: true }).click()
  await expect(dialog.getByText('Matched:')).toBeVisible()
  await expect(dialog.getByText('LINK', { exact: true }).first()).toBeVisible()

  await dialog.getByLabel('Try your keyword').fill('nice picture')
  await dialog.getByRole('button', { name: 'Test', exact: true }).click()
  await expect(dialog.getByText('No match')).toBeVisible()
})
