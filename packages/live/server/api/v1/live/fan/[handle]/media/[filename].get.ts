import { promises as fs } from 'node:fs'
import { resolve, sep } from 'node:path'

const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif'
}

/** Public: serve an uploaded fan-media image (cached, traversal-guarded). */
export default defineEventHandler(async (event) => {
  const rawHandle = getRouterParam(event, 'handle')
  const filename = getRouterParam(event, 'filename')
  if (!rawHandle || !filename) throw createError({ statusCode: 400, statusMessage: 'Invalid media path' })

  const handle = rawHandle.trim().toLowerCase()
  if (!/^[a-z0-9-]+$/.test(handle)) throw createError({ statusCode: 400, statusMessage: 'Invalid handle' })
  if (!/^[A-Za-z0-9-]+\.[a-z0-9]{2,5}$/.test(filename)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid filename' })
  }
  const ext = filename.split('.').pop()!.toLowerCase()
  const contentType = MIME_BY_EXT[ext]
  if (!contentType) throw createError({ statusCode: 404, statusMessage: 'File not found' })

  const baseDir = resolve(
    process.cwd(),
    process.env.NUXT_FILE_STORAGE_MOUNT || './upload/files',
    'live-fan',
    handle
  )
  const filePath = resolve(baseDir, filename)
  if (!filePath.startsWith(baseDir + sep)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid filename' })
  }

  let content: Buffer
  try {
    content = await fs.readFile(filePath)
  } catch (error) {
    const code = (error as { code?: string } | null)?.code
    if (code === 'ENOENT' || code === 'EISDIR' || code === 'ENOTDIR') {
      throw createError({ statusCode: 404, statusMessage: 'File not found' })
    }
    throw error
  }

  setResponseHeaders(event, {
    'Content-Type': contentType,
    'Cache-Control': 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff'
  })
  return content
})
