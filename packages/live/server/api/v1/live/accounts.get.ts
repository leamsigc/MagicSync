import { socialMediaAccountService, type SocialMediaPlatform } from '#layers/BaseDB/server/services/social-media-account.service'
import { businessAccessService } from '#layers/BaseDB/server/services/business-access.service'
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
  const query = getQuery(event) as { businessId?: string, platform?: string | string[] }
  const businessId = resolveBusinessId(auth, query.businessId)

  const access = await businessAccessService.resolve(auth.userId, businessId, event)
  if (!access.success || !access.data) {
    throw createError({ statusCode: 404, statusMessage: 'Business not found' })
  }

  const platform = typeof query.platform === 'string' && query.platform.length > 0
    ? query.platform as SocialMediaPlatform
    : undefined
  const accounts = await socialMediaAccountService.getAccounts({ businessId, platform })

  return accounts.map(account => ({
    id: account.id,
    platform: account.platform,
    accountId: account.accountId,
    accountName: account.accountName,
    isActive: account.isActive,
    tokenExpiresAt: account.tokenExpiresAt
  }))
})
