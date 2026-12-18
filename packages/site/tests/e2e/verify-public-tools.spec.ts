import { test, expect, type Page } from '@playwright/test'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { blockHeavyAssets, waitForHydration } from './helpers/e2e-utils'


test.setTimeout(300000)

const EVIDENCE_ROOT = '../../.cursor/skills/verify-magicsync/evidence'

async function shot(page: Page, slug: string, name: string): Promise<void> {
  const dir = join(EVIDENCE_ROOT, slug)
  mkdirSync(dir, { recursive: true })
  await page.screenshot({ path: join(dir, name) })
}

async function pngStats(page: Page, bytes: Buffer): Promise<{ width: number, height: number, opaqueRatio: number }> {
  return page.evaluate(async (b64: string) => {
    const img = new Image()
    img.src = `data:image/png;base64,${b64}`
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(img, 0, 0)
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    let opaque = 0
    for (let i = 3; i < data.length; i += 4) {
      if (data[i]! > 10) opaque += 1
    }
    return { width: canvas.width, height: canvas.height, opaqueRatio: opaque / (canvas.width * canvas.height) }
  }, bytes.toString('base64'))
}

function expectPngMagic(bytes: Buffer): void {
  expect(bytes.subarray(0, 8).toString('hex'), 'PNG magic bytes').toBe('89504e470d0a1a0a')
}

function makeWav(seconds: number): Buffer {
  const sampleRate = 8000
  const numSamples = sampleRate * seconds
  const dataSize = numSamples * 2
  const buffer = Buffer.alloc(44 + dataSize)
  buffer.write('RIFF', 0)
  buffer.writeUInt32LE(36 + dataSize, 4)
  buffer.write('WAVE', 8)
  buffer.write('fmt ', 12)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(sampleRate, 24)
  buffer.writeUInt32LE(sampleRate * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(dataSize, 40)
  for (let i = 0; i < numSamples; i++) {
    buffer.writeInt16LE(Math.round(Math.sin(i / 10) * 5000), 44 + i * 2)
  }
  return buffer
}

test.describe('Tools hub (/tools)', () => {
  test('every registered tool has a card link', async ({ page }) => {
    await page.goto('/tools')
    await waitForHydration(page)
    const routes = [
      '/tools/image-editor',
      '/tools/flutter-clipper',
      '/tools/text-behind-image-free',
      '/tools/og-image-generator',
      '/tools/menu-board',
      '/tools/carousel-creator',
      '/tools/video-silence-remover',
      '/tools/audio-transcription',
      '/tools/audio-player',
      '/tools/podcast',
      '/app/tools/content-split',
      '/app/tools/text-to-speech',
      '/app/tools/growth-stratergy',
      '/app/tools/video-cropper',
    ]
    for (const route of routes) {
      await expect(page.locator(`a[href="${route}"]`).first(), `hub link ${route}`).toBeAttached()
    }
    await shot(page, 'tools-hub', '01-hub.png')
  })
})

test.describe('Image editor export (/tools/image-editor)', () => {
  test('Save downloads a non-blank full-size PNG', async ({ page }) => {
    await blockHeavyAssets(page)
    await page.goto('/tools/image-editor')
    await waitForHydration(page)
    await page.addStyleTag({ content: '.fixed.bottom-6.right-6.z-50 { display: none !important; }' })
    await expect(page.locator('#workspace canvas.editor').first()).toBeVisible()

    await page.getByTestId('tab-elements').click()
    await page.getByRole('button', { name: 'Rect', exact: true }).click()
    await shot(page, 'tools-image-editor-export', '01-rect-added.png')

    const downloadPromise = page.waitForEvent('download', { timeout: 30000 })
    await page.locator('header').first().getByRole('button', { name: 'Save', exact: true }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toBe('magic_sync_design.png')
    const path = '/tmp/opencode/verify-image-editor-export.png'
    await download.saveAs(path)
    const bytes = readFileSync(path)
    expectPngMagic(bytes)
    const stats = await pngStats(page, bytes)
    expect(stats.width).toBeGreaterThan(0)
    expect(stats.height).toBeGreaterThan(0)
    expect(stats.opaqueRatio, 'exported design must not be blank').toBeGreaterThan(0.5)
    await shot(page, 'tools-image-editor-export', '02-after-save.png')
  })
})

test.describe('OG image generator (/tools/og-image-generator)', () => {
  test('edit the title and download a 1200x630 PNG', async ({ page }) => {
    await blockHeavyAssets(page)
    await page.goto('/tools/og-image-generator')
    await waitForHydration(page)
    await expect(page.locator('#og-export-stage')).toBeVisible()
    await shot(page, 'tools-og-export', '01-default-stage.png')

    await page.getByRole('button', { name: 'Content', exact: true }).click()
    const titleField = page.getByLabel('Title', { exact: true })
    await expect(titleField).toBeVisible({ timeout: 10000 })
    await titleField.fill('E2E OG Export')
    await expect(page.locator('#og-export-stage')).toContainText('E2E OG Export')
    await shot(page, 'tools-og-export', '02-title-edited.png')

    const downloadPromise = page.waitForEvent('download', { timeout: 60000 })
    await page.getByRole('button', { name: /Download PNG/ }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toMatch(/e2e-og-export-1200x630\.png$/)
    const path = '/tmp/opencode/verify-og-export.png'
    await download.saveAs(path)
    const bytes = readFileSync(path)
    expectPngMagic(bytes)
    const stats = await pngStats(page, bytes)
    expect(stats.width).toBe(1200)
    expect(stats.height).toBe(630)
    expect(stats.opaqueRatio, 'OG export must not be blank').toBeGreaterThan(0.9)
    // exact match: the Nuxt UI toast also renders an aria-live announcer
    // ("Notification Download started") which would trip strict mode.
    await expect(page.getByText('Download started', { exact: true })).toBeVisible({ timeout: 10000 })
    await shot(page, 'tools-og-export', '03-download-toast.png')
  })
})

test.describe('Menu board PDF export (/tools/menu-board)', () => {
  test('guest board exports a PDF download', async ({ page }) => {
    await page.goto('/tools/menu-board')
    await waitForHydration(page)
    await expect(page.getByTestId('current-board-panel')).toBeVisible({ timeout: 20000 })
    await expect(page.getByTestId('storage-mode-badge')).toContainText('device')
    await shot(page, 'tools-menu-board-pdf', '01-guest-board.png')

    await page.getByTestId('open-pdf-export').click()
    await expect(page.getByTestId('pdf-export-modal')).toBeVisible()
    await shot(page, 'tools-menu-board-pdf', '02-pdf-modal.png')

    const downloadPromise = page.waitForEvent('download', { timeout: 90000 })
    await page.getByTestId('export-pdf-submit').click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toBe('menu-export-1080p.pdf')
    const path = '/tmp/opencode/verify-menu-board-export.pdf'
    await download.saveAs(path)
    const bytes = readFileSync(path)
    expect(bytes.subarray(0, 5).toString('ascii'), 'PDF magic bytes').toBe('%PDF-')
    expect(bytes.length).toBeGreaterThan(1000)
    await shot(page, 'tools-menu-board-pdf', '03-after-export.png')
  })
})

test.describe('Flutter clipper (/tools/flutter-clipper)', () => {
  test('changing the clipper type regenerates the code output', async ({ page }) => {
    await blockHeavyAssets(page)
    await page.goto('/tools/flutter-clipper')
    await waitForHydration(page)
    const code = page.locator('code').first()
    await expect(code).toContainText('ClipRect')
    await shot(page, 'tools-flutter-clipper', '01-cliprect.png')

    // The control is a Nuxt UI USelect (combobox button), not a native
    // <select> — open the popover and click the option (role=option).
    await page.getByLabel('Clipper Type').click()
    await page.getByRole('option', { name: 'ClipOval', exact: true }).click()
    await expect(code).toContainText('ClipOval')
    await shot(page, 'tools-flutter-clipper', '02-clipoval.png')
  })
})

test.describe('Audio player (/tools/audio-player)', () => {
  test('uploaded WAV plays and the time display advances', async ({ page }) => {
    await blockHeavyAssets(page)
    await page.goto('/tools/audio-player')
    await waitForHydration(page)
    await page.setInputFiles('input[type="file"][accept="audio/*"]', {
      name: 'e2e-tone.wav',
      mimeType: 'audio/wav',
      buffer: makeWav(3),
    })
    await expect(page.getByText('e2e-tone.wav')).toBeVisible()
    await shot(page, 'tools-audio-player', '01-uploaded.png')

    const playButton = page.locator('main button.rounded-full').first()
    await expect(playButton).toBeVisible({ timeout: 15000 })
    await playButton.click()
    const timeDisplay = page.locator('main .font-mono').first()
    await expect(timeDisplay).not.toHaveText(/^00:00/, { timeout: 10000 })
    await shot(page, 'tools-audio-player', '02-playing.png')
  })
})

test.describe('Audio transcription (/tools/audio-transcription)', () => {
  test('uploading audio creates a project and starts processing', async ({ page }) => {
    await blockHeavyAssets(page)
    await page.goto('/tools/audio-transcription')
    await waitForHydration(page)
    await shot(page, 'tools-audio-transcription', '01-dropzone.png')

    await page.locator('input[type="file"]').first().setInputFiles({
      name: 'e2e-speech.wav',
      mimeType: 'audio/wav',
      buffer: makeWav(2),
    })

    await expect(page.getByText('e2e-speech.wav').first()).toBeVisible({ timeout: 30000 })
    await shot(page, 'tools-audio-transcription', '02-project-created.png')
  })
})

test.describe('Video silence remover (/tools/video-silence-remover)', () => {
  test('renders upload zone, threshold controls after upload, and record option', async ({ page }) => {
    await blockHeavyAssets(page)
    await page.goto('/tools/video-silence-remover')
    await waitForHydration(page)
    await expect(page.locator('h1')).toBeVisible()
    await shot(page, 'tools-video-silence', '01-landing.png')

    await expect(page.getByRole('button', { name: /record/i }).first()).toBeVisible()

    const mp4 = Buffer.from(
      'AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAAIZnJlZQAABJttb292AAAAbG12aGQAAAAAAAAAAAAAAAAAAAAA',
      'base64',
    )
    await page.locator('input[type="file"]').first().setInputFiles({ name: 'clip.mp4', mimeType: 'video/mp4', buffer: mp4 })
    await expect(page.getByText(/threshold/i).first()).toBeVisible({ timeout: 15000 })
    await shot(page, 'tools-video-silence', '02-threshold.png')
  })
})

test.describe('Podcast player (/tools/podcast) — real API, guest favorites', () => {
  test('real search returns results and favoriting persists locally', async ({ page }) => {
    await page.goto('/tools/podcast')
    await waitForHydration(page)
    await page.getByTestId('podcast-search-input').fill('technology')
    await expect(page.getByTestId('podcast-results')).toBeVisible({ timeout: 45000 })
    await shot(page, 'tools-podcast', '01-search-results.png')

    await page.getByTestId('podcast-card').first().click()
    await expect(page.getByTestId('podcast-title')).toBeVisible({ timeout: 30000 })
    const favoriteToggle = page.getByTestId('podcast-favorite-toggle')
    await favoriteToggle.click()
    await shot(page, 'tools-podcast', '02-favorited.png')

    await page.getByTestId('podcast-back').click()
    await expect(page.getByTestId('podcast-favorites')).toBeVisible({ timeout: 15000 })
    await shot(page, 'tools-podcast', '03-favorites-list.png')
  })
})

test.describe('Carousel creator (/tools/carousel-creator)', () => {
  test('per-slide download produces a non-blank PNG', async ({ page }) => {
    await blockHeavyAssets(page)
    await page.goto('/tools/carousel-creator')
    await waitForHydration(page)
    await page.addStyleTag({ content: '.fixed.bottom-6.right-6.z-50 { display: none !important; }' })
    await expect(page.locator('#carousel-stage')).toBeVisible()
    await expect(page.getByTestId('slide-counter')).toHaveText('1/1')
    await shot(page, 'tools-carousel-export', '01-studio.png')

    const downloadPromise = page.waitForEvent('download', { timeout: 60000 })
    await page.getByTestId('pill-download').click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toMatch(/^carousel_01\.png$/)
    const path = '/tmp/opencode/verify-carousel-export.png'
    await download.saveAs(path)
    const bytes = readFileSync(path)
    expectPngMagic(bytes)
    const stats = await pngStats(page, bytes)
    expect(stats.width).toBe(1080)
    expect(stats.height).toBeGreaterThanOrEqual(1080)
    expect(stats.opaqueRatio, 'slide export must not be blank').toBeGreaterThan(0.9)
    await shot(page, 'tools-carousel-export', '02-after-download.png')
  })
})