import { test, expect, type Page } from '@playwright/test'
import { deflateSync } from 'node:zlib'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { waitForHydration } from './helpers/e2e-utils'
import { captureRouteAction } from './helpers/route-screenshots'


test.setTimeout(300000)

const EVIDENCE = '../../.cursor/skills/verify-magicsync/evidence/tools-text-export'
const TMP_EXPORT = '/tmp/opencode/verify-tbi-export.png'
const ROUTE = '/tools/text-behind-image-free'

function crc32(buf: Buffer): number {
  const table: number[] = []
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1
    table[n] = c
  }
  let crc = 0xFFFFFFFF
  for (const byte of buf) crc = table[(crc ^ byte) & 0xFF]! ^ (crc >>> 8)
  return (crc ^ 0xFFFFFFFF) >>> 0
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

function makeSubjectPng(width: number, height: number): Buffer {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  const raw = Buffer.alloc((width * 4 + 1) * height)
  const cx = width / 2
  const cy = height / 2
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1)
    for (let x = 0; x < width; x++) {
      const i = rowStart + 1 + x * 4
      const inEllipse = ((x - cx) / (width * 0.22)) ** 2 + ((y - cy) / (height * 0.34)) ** 2 <= 1
      const [r, g, b] = inEllipse ? [40, 40, 60] : [135, 206, 235]
      raw[i] = r!
      raw[i + 1] = g!
      raw[i + 2] = b!
      raw[i + 3] = 255
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

async function shot(page: Page, name: string): Promise<void> {
  mkdirSync(EVIDENCE, { recursive: true })
  await page.screenshot({ path: join(EVIDENCE, name), fullPage: false })
}

async function uploadAndProcess(page: Page): Promise<void> {
  await page.goto(ROUTE)
  await waitForHydration(page)
  await shot(page, '01-landing.png')
  await captureRouteAction(page, { route: ROUTE, action: 'page' })

  await page.locator('input[type="file"]').first().setInputFiles({
    name: 'e2e-subject.png',
    mimeType: 'image/png',
    buffer: makeSubjectPng(320, 320),
  })
  await shot(page, '02-uploaded-processing.png')

  const useImage = page.getByTestId('tbi-use-image')
  await expect(useImage, 'background removal never finished (model download needs network access to huggingface.co)').toBeVisible({ timeout: 240000 })
  await shot(page, '03-preview-ready.png')
  await useImage.click()
  await expect(page.locator('#editor-container')).toBeVisible({ timeout: 30000 })
  await captureRouteAction(page, { route: ROUTE, action: 'editor' })
}

async function editActiveLayerText(page: Page, text: string): Promise<void> {
  await page.getByTestId('tbi-toolbar-layers').click()
  const textarea = page.getByTestId('tbi-text-input')
  await expect(textarea).toBeVisible({ timeout: 10000 })
  await textarea.fill(text)
  await expect(page.locator('#editor-container')).toContainText(text)
  await page.keyboard.press('Escape')
}

interface PngStats {
  width: number
  height: number
  total: number
  opaque: number
  sky: number
  white: number
}

async function analyzePng(page: Page, bytes: Buffer): Promise<PngStats> {
  return page.evaluate(async (b64: string) => {
    const isSky = (r: number, g: number, b: number) =>
      Math.abs(r - 135) < 30 && Math.abs(g - 206) < 30 && Math.abs(b - 235) < 30
    const isWhite = (r: number, g: number, b: number) => r > 200 && g > 200 && b > 200
    const countPixels = (data: Uint8ClampedArray) => {
      let opaque = 0
      let sky = 0
      let white = 0
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3]! <= 10) continue
        opaque += 1
        if (isSky(data[i]!, data[i + 1]!, data[i + 2]!)) sky += 1
        if (isWhite(data[i]!, data[i + 1]!, data[i + 2]!)) white += 1
      }
      return { opaque, sky, white }
    }

    const img = new Image()
    img.src = `data:image/png;base64,${b64}`
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(img, 0, 0)
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const counts = countPixels(data)
    return { width: canvas.width, height: canvas.height, total: canvas.width * canvas.height, ...counts }
  }, bytes.toString('base64'))
}

async function downloadExport(page: Page, savePath: string, evidenceName = 'exported.png'): Promise<Buffer> {
  await page.getByTestId('tbi-toolbar-actions').click()
  const downloadBtn = page.getByTestId('tbi-download')
  await expect(downloadBtn).toBeVisible({ timeout: 10000 })

  const downloadPromise = page.waitForEvent('download', { timeout: 60000 })
  await downloadBtn.click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('text-over-image.png')
  await shot(page, '06-download-fired.png')
  await download.saveAs(savePath)
  mkdirSync(EVIDENCE, { recursive: true })
  await download.saveAs(join(EVIDENCE, evidenceName))
  return readFileSync(savePath)
}

function expectValidExport(bytes: Buffer, stats: PngStats, width: number, height: number, minOpaque = 0.9): void {
  expect(bytes.subarray(0, 8).toString('hex'), 'PNG magic bytes').toBe('89504e470d0a1a0a')
  expect(stats.width, 'export width must be the design resolution').toBe(width)
  expect(stats.height, 'export height must be the design resolution').toBe(height)
  expect(stats.opaque / stats.total, 'export must not be blank').toBeGreaterThan(minOpaque)
  expect(stats.sky / stats.total, 'base image pixels must survive the export').toBeGreaterThan(0.2)
  expect(stats.white, 'text layer must render into the export').toBeGreaterThan(500)
}

test.describe('Text over image export (/tools/text-behind-image-free)', () => {
  test('Download exports a full-resolution PNG containing the image and text', async ({ page }) => {
    await uploadAndProcess(page)
    await shot(page, '04-editor.png')

    await editActiveLayerText(page, 'E2E EXPORT')
    await shot(page, '05-text-edited.png')

    const bytes = await downloadExport(page, TMP_EXPORT)
    const stats = await analyzePng(page, bytes)
    expectValidExport(bytes, stats, 1080, 1080)

    // exact match skips the aria-live announcer whose text is "Notification Download started"
    await expect(page.getByText('Download started', { exact: true })).toBeVisible({ timeout: 10000 })
    await shot(page, '07-export-success-toast.png')
    await captureRouteAction(page, { route: ROUTE, action: 'exported' })
    writeFileSync(join(EVIDENCE, 'export-stats.json'), JSON.stringify(stats, null, 2))
  })

  test('export follows the selected social preset (4:5 -> 1080x1350)', async ({ page }) => {
    await uploadAndProcess(page)
    await editActiveLayerText(page, 'PRESET 4:5')

    const toolbar = page.locator('div.bg-black.rounded-full').first()
    await toolbar.locator('button').nth(1).click()
    await page.getByRole('button', { name: /Instagram Portrait/ }).click()
    await page.keyboard.press('Escape')
    await expect(page.locator('#editor-container')).toBeVisible()
    await shot(page, '08-ratio-45-selected.png')

    const bytes = await downloadExport(page, '/tmp/opencode/verify-tbi-export-45.png', 'exported-4x5.png')
    const stats = await analyzePng(page, bytes)
    expectValidExport(bytes, stats, 1080, 1350, 0.75)
    await shot(page, '09-export-45-success.png')
  })
})