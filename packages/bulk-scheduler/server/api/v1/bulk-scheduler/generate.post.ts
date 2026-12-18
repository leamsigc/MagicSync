import { checkUserIsLogin } from '#layers/BaseAuth/server/utils/AuthHelpers'
import { bulkSchedulerService, type BulkGenerateRequest } from '#layers/BaseBulkScheduler/server/services/bulkScheduler.service'
import { accessErrorStatus, requireBusinessAccess } from '#layers/BaseDB/server/utils/business-access'

export default defineEventHandler(async (event) => {
  const log = useLogger(event)
  try {
    const user = await checkUserIsLogin(event)
    log.set({ userId: user.id })

    const body = await readBody(event)
    log.set({ platforms: body.platforms, businessId: body.businessId })

    if (!body.templateContent) {
      log.error('Template content is required', {})
      throw createError({
        statusCode: 400,
        statusMessage: 'Template content is required'
      })
    }

    if (!body.platforms || !Array.isArray(body.platforms) || body.platforms.length === 0) {
      log.error('At least one platform is required', {})
      throw createError({
        statusCode: 400,
        statusMessage: 'At least one platform is required'
      })
    }

    if (!body.businessId) {
      log.error('Business ID is required', {})
      throw createError({
        statusCode: 400,
        statusMessage: 'Business ID is required'
      })
    }

    const access = await requireBusinessAccess(event, user.id, body.businessId)
    if (!access.success || !access.data) {
      throw createError({
        statusCode: accessErrorStatus(access.code),
        statusMessage: access.error ?? 'You do not have permission to generate posts for this business'
      })
    }

    if (!body.startDate || !body.endDate) {
      log.error('Date range (startDate and endDate) is required', {})
      throw createError({
        statusCode: 400,
        statusMessage: 'Date range (startDate and endDate) is required'
      })
    }

    if (!body.contentRows || !Array.isArray(body.contentRows) || body.contentRows.length === 0) {
      log.error('At least one content row is required', {})
      throw createError({
        statusCode: 400,
        statusMessage: 'At least one content row is required'
      })
    }

    log.info('Generating bulk posts', { contentRowsCount: body.contentRows.length })

    const request: BulkGenerateRequest = {
      templateContent: body.templateContent,
      variables: body.variables || [],
      contentRows: body.contentRows,
      platforms: body.platforms,
      businessId: body.businessId,
      dateRange: {
        startDate: new Date(body.startDate),
        endDate: new Date(body.endDate)
      },
      skipWeekends: body.skipWeekends || false,
      businessHoursOnly: body.businessHoursOnly || false,
      firstComment: body.firstComment
    }

    const result = await bulkSchedulerService.bulkGenerate(user.id, request)

    if (!result.success) {
      log.error('Failed to generate bulk posts', { errors: result.errors })
      throw createError({
        statusCode: 400,
        statusMessage: 'Failed to generate bulk posts',
        data: { errors: result.errors }
      })
    }

    log.info('Bulk posts generated', { created: result.created, failed: result.failed })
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
