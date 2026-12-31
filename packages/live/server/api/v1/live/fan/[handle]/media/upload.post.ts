import { readMultipartFormData } from 'h3'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { liveFanService } from '#layers/BaseLive/server/services/live-fan.service'
import { requireLiveAuth } from '#layers/BaseLive/server/utils/live-auth'

const MAX_IMAGE_BYTES = 8 * 1024 * 1024

const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif'
}

function sniffImageMime(data: Uint8Array): string | null {
  if (data.length >= 3 && data[0] === 0xFF && data[1] === 0xD8 && data[2] === 0xFF) return 'image/jpeg'
  if (
    data.length >= 8
    && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4E && data[3] === 0x47
    && data[4] === 0x0D && data[5] === 0x0A && data[6] === 0x1A && data[7] === 0x0A
  ) return 'image/png'
  if (data.length >= 6) {
    const sig = Buffer.from(data.subarray(0, 6)).toString('ascii')
    if (sig === 'GIF87a' || sig === 'GIF89a') return 'image/gif'
  }
  if (data.length >= 12) {
    const riff = Buffer.from(data.subarray(0, 4)).toString('ascii')
    const webp = Buffer.from(data.subarray(8, 12)).toString('ascii')
    if (riff === 'RIFF' && webp === 'WEBP') return 'image/webp'
  }
  return null
}

/** Viewer: upload an image for a media/message order (jpg/jpeg/png/webp/gif ≤ 8 MB). */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  if (auth.via !== 'session') throw createError({ statusCode: 403, statusMessage: 'Media upload requires a signed-in viewer' })
  const rawHandle = getRouterParam(event, 'handle')
  if (!rawHandle) throw createError({ statusCode: 400, statusMessage: 'Handle is required' })
  const handle = rawHandle.trim().toLowerCase()
  if (!/^[a-z0-9-]+$/.test(handle)) throw createError({ statusCode: 400, statusMessage: 'Invalid handle' })
  // Ensure the fan page exists and is enabled before writing under its folder.
  await liveFanService.getByHandle(handle)

  const formData = await readMultipartFormData(event)
  if (!formData || formData.length === 0) {
    throw createError({ statusCode: 400, statusMessage: 'No file uploaded' })
  }
  const filePart = formData.find(part => part.name === 'file' && part.filename && part.data)
    ?? formData.find(part => part.filename && part.data)
  if (!filePart || !filePart.filename || !filePart.data) {
    throw createError({ statusCode: 400, statusMessage: 'File field "file" is required' })
  }

  const originalName = filePart.filename
  const ext = originalName.includes('.') ? originalName.split('.').pop()!.toLowerCase() : ''
  const expectedMime = MIME_BY_EXT[ext]
  if (!expectedMime) {
    throw createError({ statusCode: 400, statusMessage: 'Unsupported image type (use jpg, jpeg, png, webp or gif)' })
  }

  const bytes = Buffer.from(filePart.data)
  if (bytes.length === 0) throw createError({ statusCode: 400, statusMessage: 'File is empty' })
  if (bytes.length > MAX_IMAGE_BYTES) {
    throw createError({ statusCode: 413, statusMessage: 'File is too large (max 8 MB)' })
  }
  const detectedMime = sniffImageMime(bytes)
  if (!detectedMime || detectedMime !== expectedMime) {
    throw createError({ statusCode: 400, statusMessage: 'File content does not match an allowed image type' })
  }

  const filename = `${crypto.randomUUID()}.${ext}`
  const uploadDir = join(
    process.cwd(),
    process.env.NUXT_FILE_STORAGE_MOUNT || './upload/files',
    'live-fan',
    handle
  )
  await mkdir(uploadDir, { recursive: true })
  await writeFile(join(uploadDir, filename), bytes)

  return {
    url: `/api/v1/live/fan/${handle}/media/${filename}`,
    kind: 'image',
    name: originalName.slice(0, 120)
  }
})
