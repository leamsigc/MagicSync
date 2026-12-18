import { test, expect } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { createTestUser, loginWith, createActiveBusiness, waitForHydration } from './helpers/e2e-utils'

test.setTimeout(300000)

test('media upload, folder api, and delete work for a throwaway user', async ({ page, playwright }) => {
  const authed = await playwright.request.newContext({ baseURL: 'http://localhost:3000' })
  const user = await createTestUser(authed)
  await loginWith(page, user)
  const business = await createActiveBusiness(authed, user)

  const png = Buffer.from([
    137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,
    0,0,0,1,0,0,0,1,8,6,0,0,0,31,21,196,137,
    0,0,0,13,73,68,65,84,120,156,99,248,15,0,0,1,1,0,5,0,250,175,
    0,0,0,0,73,69,78,68,174,66,96,130
  ])
  const filePath = '/tmp/verify-e2e-media.png'
  writeFileSync(filePath, png)

  await page.goto('/app/media')
  await waitForHydration(page)
  await expect(page.getByRole('heading', { name: 'Asset Gallery' })).toBeVisible({ timeout: 60000 })

  await page.getByRole('button', { name: 'Upload Assets' }).first().click()
  await expect(page.getByRole('dialog', { name: 'Upload Assets' })).toBeVisible()
  await page.locator('input[type="file"]').setInputFiles(filePath)
  await expect(page.getByText('Upload completed successfully').first()).toBeVisible({ timeout: 60000 })

  await page.goto('/app/media')
  await waitForHydration(page)
  await expect(page.getByText('verify-e2e-media.png').first()).toBeVisible({ timeout: 30000 })

  const listRes = await authed.get('/api/v1/assets?own=true&limit=50')
  expect(listRes.ok()).toBeTruthy()
  const listBody = await listRes.json()
  const asset = listBody.data.find((a: any) => a.originalName === 'verify-e2e-media.png')
  expect(asset).toBeTruthy()

  const createFolder = await authed.post('/api/v1/assets/folders', { data: { businessId: business.id, name: 'Campaigns' } })
  expect(createFolder.ok(), await createFolder.text()).toBeTruthy()
  const folder = (await createFolder.json()).data

  const foldersRes = await authed.get(`/api/v1/assets/folders?businessId=${business.id}`)
  expect(foldersRes.ok()).toBeTruthy()
  const foldersBody = await foldersRes.json()
  expect(foldersBody.data.some((f: any) => f.id === folder.id && f.name === 'Campaigns')).toBe(true)

  await page.goto('/app/media')
  await waitForHydration(page)
  await expect(page.getByText('verify-e2e-media.png').first()).toBeVisible({ timeout: 30000 })

  const moveRes = await authed.post('/api/v1/assets/move', { data: { businessId: business.id, folderId: folder.id, assetIds: [asset.id] } })
  expect(moveRes.ok(), await moveRes.text()).toBeTruthy()
  const moveBody = await moveRes.json()
  expect(moveBody.data?.moved ?? moveBody.moved).toBe(1)

  const inFolder = await authed.get(`/api/v1/assets?businessId=${business.id}&folderId=${folder.id}`)
  expect(inFolder.ok()).toBeTruthy()
  const inFolderBody = await inFolder.json()
  expect(inFolderBody.data.some((a: any) => a.id === asset.id)).toBe(true)

  const delRes = await authed.delete(`/api/v1/assets/${asset.id}`)
  expect(delRes.ok()).toBeTruthy()

  const listAfter = await authed.get('/api/v1/assets?own=true&limit=50')
  const listAfterBody = await listAfter.json()
  expect(listAfterBody.data.find((a: any) => a.id === asset.id)).toBeFalsy()
})
