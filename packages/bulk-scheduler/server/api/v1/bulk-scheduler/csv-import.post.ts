import { checkUserIsLogin } from '#layers/BaseAuth/server/utils/AuthHelpers'
import { parseFromBuffer } from '#layers/BaseBulkScheduler/utils/csvParser'
import { bulkSchedulerService, type CsvImportRequest } from '#layers/BaseBulkScheduler/server/services/bulkScheduler.service'
import { accessErrorStatus, requireBusinessAccess } from '#layers/BaseDB/server/utils/business-access'

export default defineEventHandler(async (event) => {
  const log = useLogger(event)
  try {
    const user = await checkUserIsLogin(event)
    log.set({ userId: user.id })

    const formData = await readMultipartFormData(event)
    if (!formData) {
      log.error('No form data provided', {})
      throw createError({
        statusCode: 400,
        statusMessage: 'No form data provided'
      })
    }

    let csvData: Buffer | null = null
    let platforms: string[] = []
    let businessId = ''
    let startDate: Date | undefined
    let endDate: Date | undefined
    let distributeEvenly = false
    let selectedAssets: string[] = []

    // h3 v2 multipart field data is a Uint8Array; its toString() would emit
    // comma-separated bytes instead of decoding the field.
    const fieldText = (data: Uint8Array) => Buffer.from(data).toString('utf8')

    for (const field of formData) {
      if (field.name === 'file' && field.data) {
        csvData = Buffer.from(field.data)
      } else if (field.name === 'platforms') {
        platforms = JSON.parse(fieldText(field.data))
      } else if (field.name === 'businessId') {
        businessId = fieldText(field.data)
      } else if (field.name === 'startDate') {
        startDate = new Date(fieldText(field.data))
      } else if (field.name === 'endDate') {
        endDate = new Date(fieldText(field.data))
      } else if (field.name === 'distributeEvenly') {
        distributeEvenly = fieldText(field.data) === 'true'
      } else if (field.name === 'selectedAssets') {
        selectedAssets = JSON.parse(fieldText(field.data))
      }
    }

    log.set({ businessId, platforms, distributeEvenly })

    if (!csvData) {
      log.error('CSV file is required', {})
      throw createError({
        statusCode: 400,
        statusMessage: 'CSV file is required'
      })
    }

    if (!businessId) {
      log.error('Business ID is required', {})
      throw createError({
        statusCode: 400,
        statusMessage: 'Business ID is required'
      })
    }

    const access = await requireBusinessAccess(event, user.id, businessId)
    if (!access.success || !access.data) {
      throw createError({
        statusCode: accessErrorStatus(access.code),
        statusMessage: access.error ?? 'You do not have permission to import posts for this business'
      })
    }

    if (!platforms || platforms.length === 0) {
      log.error('At least one platform is required', {})
      throw createError({
        statusCode: 400,
        statusMessage: 'At least one platform is required'
      })
    }

    const parseResult = await parseFromBuffer(csvData)
    if (!parseResult.success || !parseResult.data) {
      log.error('CSV parsing failed', { errors: parseResult.errors })
      throw createError({
        statusCode: 400,
        statusMessage: 'CSV parsing failed',
        data: { errors: parseResult.errors }
      })
    }

    log.info('CSV parsed successfully', { rowsCount: parseResult.data.length })

    const request: CsvImportRequest = {
      posts: parseResult.data,
      platforms,
      businessId,
      dateRange: startDate && endDate ? { startDate, endDate } : undefined,
      distributeEvenly,
      selectedAssets
    }

    const result = await bulkSchedulerService.bulkCreateFromCsv(user.id, request)

    if (!result.success) {
      log.error('Failed to import posts from CSV', { errors: result.errors })
      throw createError({
        statusCode: 400,
        statusMessage: 'Failed to import posts from CSV',
        data: { errors: result.errors }
      })
    }

    log.info('CSV import completed', { created: result.created, failed: result.failed })
    return {
      success: true,
      data: {
        created: result.created,
        failed: result.failed,
        postIds: result.postIds
      }
    }
  } catch (error: unknown) {
    if (error && typeof error === 'object' && 'statusCode' in error) {
      throw error
    }

    const errorMessage = error instanceof Error ? error.message : 'Unknown error'
    log.error('Internal server error', { error: errorMessage })
    throw createError({
      statusCode: 500,
      statusMessage: 'Internal server error'
    })
  }
})
