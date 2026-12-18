import { aiToolsFacade } from '#ai-tools/server/services/aiToolsFacade.service'
import { readMultipartFormData, createError } from 'h3'
import { writeFile, mkdir } from 'fs/promises'
import { join } from 'path'
import { createHash } from 'crypto'

const ALLOWED_TYPES = [
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/html',
  'text/csv',
  'application/json',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]
const MAX_SIZE = 10 * 1024 * 1024

export default defineEventHandler(async (event) => {
  const log = useLogger(event)
  const user = await aiToolsFacade.authenticate(event)

  const formData = await readMultipartFormData(event)
  log.set({ hasFile: !!formData?.find(f => f.name === 'file') })
  if (!formData) {
    throw createError({ statusCode: 400, statusMessage: 'No file uploaded' })
  }

  const fileField = formData.find(f => f.name === 'file')
  if (!fileField || !fileField.data) {
    throw createError({ statusCode: 400, statusMessage: 'File field required' })
  }

  let folderId: string | undefined = undefined
  const folderIdField = formData.find(f => f.name === 'folderId')
  if (folderIdField?.data) {
    // h3 v2 multipart field data is a Uint8Array; its toString() would emit
    // comma-separated bytes instead of decoding the field.
    const val = Buffer.from(folderIdField.data).toString('utf8')
    folderId = val && val.trim() ? val : undefined
  }

  const filename = fileField.filename || 'unknown'
  const mimeType = fileField.type || 'application/octet-stream'
  const size = fileField.data.length

  if (size > MAX_SIZE) {
    throw createError({ statusCode: 400, statusMessage: 'File too large (max 10MB)' })
  }

  if (!ALLOWED_TYPES.includes(mimeType)) {
    throw createError({ statusCode: 400, statusMessage: `Unsupported file type: ${mimeType}` })
  }

  const uploadDir = join(process.cwd(), 'upload', 'documents', user.id)
  await mkdir(uploadDir, { recursive: true })

  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_')
  const storageName = `${crypto.randomUUID()}_${safeName}`
  const storagePath = join(uploadDir, storageName)
  await writeFile(storagePath, fileField.data)

  const contentHash = createHash('sha256').update(fileField.data).digest('hex')

  const existing = await aiToolsFacade.checkDocumentDuplicate(contentHash, user.id)
  if (existing.data) {
    throw createError({ statusCode: 409, statusMessage: 'Document already uploaded' })
  }

  const result = await aiToolsFacade.createDocument(user.id, {
    filename: storageName,
    originalName: filename,
    mimeType,
    size,
    storagePath: `documents/${user.id}/${storageName}`,
    contentHash,
    folderId,
    metadata: { uploadedAt: new Date().toISOString() },
  })

  if (result.error) {
    throw createError({ statusCode: 500, statusMessage: result.error })
  }

  return result.data
})
