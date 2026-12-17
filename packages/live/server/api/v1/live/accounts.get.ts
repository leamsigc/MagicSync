import { and, eq } from 'drizzle-orm'
import { useDrizzle } from '#layers/BaseDB/server/utils/drizzle'
import { businessAccessService } from '#layers/BaseDB/server/services/business-access.service'
import { socialMediaAccounts } from '#layers/BaseDB/db/schema'
import { requireLiveAuth, resolveBusinessId } from '#layers/BaseLive/server/utils/live-auth'

/**
 * Connected accounts the MagicSync Live app can go live with.
 *
 * Returns the social accounts connected in MagicSync for the API key's
 * business (Facebook Pages first). Tokens are never exposed.
 * `?platform=facebook` filters by platform.
 */
export default defineEventHandler(async (event) => {
  const auth = await requireLiveAuth(event)
  const query = getQuery(event) as { businessId?: string, platform?: string }
  const businessId = resolveBusinessId(auth, query.businessId)

  const access = await businessAccessService.resolve(auth.userId, businessId, event)
  if (!access.success || !access.data) {
    throw createError({ statusCode: 404, statusMessage: 'Business not found' })
  }

  const db = useDrizzle()
  const where = query.platform
    ? and(
        eq(socialMediaAccounts.businessId, businessId),
        eq(socialMediaAccounts.platform, query.platform as never)
      )
    : eq(socialMediaAccounts.businessId, businessId)

  return db
    .select({
      id: socialMediaAccounts.id,
      platform: socialMediaAccounts.platform,
      accountId: socialMediaAccounts.accountId,
      accountName: socialMediaAccounts.accountName,
      isActive: socialMediaAccounts.isActive,
      tokenExpiresAt: socialMediaAccounts.tokenExpiresAt
    })
    .from(socialMediaAccounts)
    .where(where)
})
