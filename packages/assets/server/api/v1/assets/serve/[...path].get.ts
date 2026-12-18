import { basename } from 'node:path'
import { checkUserIsLogin } from '#layers/BaseAuth/server/utils/AuthHelpers'
import { assetBlobKey, useAssetBlobStore } from '#layers/BaseShared/server/services/asset-blob-store'

const SAFE_FILENAME = /^(?!\.{1,2}$)[A-Za-z0-9._-]+$/

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  mp4: 'video/mp4',
  webm: 'video/webm',
  pdf: 'application/pdf',
  txt: 'text/plain',
  json: 'application/json',
}

function contentTypeFor(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() ?? ''
  return MIME_BY_EXTENSION[ext] ?? 'application/octet-stream'
}

export default defineEventHandler(async (event) => {
  const log = useLogger(event)

  try {
    const user = await checkUserIsLogin(event)
    log.set({ userId: user.id })

    const path = getRouterParam(event, 'path')
    log.set({ path })

    if (!path) {
      throw createError({
        statusCode: 400,
        statusMessage: 'File path is required'
      })
    }

    // Only a bare filename: the legacy catch-all path cannot escape the
    // owner's folder, and it resolves through the same blob driver as serve.
    const safeName = basename(path)
    if (!SAFE_FILENAME.test(safeName)) {
      throw createError({ statusCode: 400, statusMessage: 'Invalid file path' })
    }

    let fileBuffer: Buffer
    try {
      fileBuffer = await useAssetBlobStore().get(assetBlobKey(user.id, safeName))
    } catch {
      throw createError({
        statusCode: 404,
        statusMessage: 'File not found'
      })
    }

    // Private user content: never let a shared cache store it for another
    // user, and never let the browser sniff it into executable HTML.
    setHeader(event, 'Content-Type', contentTypeFor(safeName))
    setHeader(event, 'Cache-Control', 'private, max-age=31536000, immutable')
    setHeader(event, 'X-Content-Type-Options', 'nosniff')

    return fileBuffer
  } catch (error) {
    if (error && typeof error === 'object' && 'statusCode' in error) {
      throw error
    }

    log.error('Failed to serve file', { error })
    throw createError({
      statusCode: 500,
      statusMessage: 'Internal server error'
    })
  }
})
