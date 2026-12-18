import { socialMediaAccountService, type SocialMediaPlatform } from "#layers/BaseDB/server/services/social-media-account.service"
import { checkUserIsLogin } from "#layers/BaseAuth/server/utils/AuthHelpers"
import { accessErrorStatus, requireBusinessOwner } from '#layers/BaseDB/server/utils/business-access'
import { sanitizeSocialMediaAccount } from "#layers/BaseDB/server/services/social-media-account.service"
import { validatePublicSiteUrl } from '#layers/BaseDB/server/utils/url-allowlist'

/**
 * Accept a bare host (`pds.example.com`) or a full URL and return a normalized
 * service URL. `AtpAgent` does `new URL(service)`, so a scheme-less host throws
 * (`Invalid URL`) — which used to be masked as a bogus 401 on connect.
 */
function normalizeServiceUrl(input?: string): string {
  const raw = (input || '').trim()
  if (!raw) return 'https://bsky.social'
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
  return withScheme.replace(/\/+$/, '')
}

async function assertPublicServiceUrl(service: string): Promise<void> {
  const siteUrlError = await validatePublicSiteUrl(service)
  if (siteUrlError) {
    throw createError({ statusCode: 400, statusMessage: siteUrlError })
  }
}
export default defineEventHandler(async (event) => {
  const log = useLogger(event)
  try {
    const platform = getRouterParam(event, 'platform') as SocialMediaPlatform
    log.set({ platform })

    const body = await readBody(event)

    const user = await checkUserIsLogin(event)
    log.set({ userId: user.id })

    const { businessId, ...credentials } = body

    if (!businessId) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Business ID is required'
      })
    }

    log.set({ businessId })

    const access = await requireBusinessOwner(event, user.id, businessId)
    if (!access.success || !access.data) {
      throw createError({ statusCode: accessErrorStatus(access.code), statusMessage: access.error })
    }

    if (!credentials) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Credentials are required'
      })
    }

    let accountInfo: { id: string; name: string; accessToken: string, baseUrl: string, username: string, picture: string } | null = null

    switch (platform) {
      case 'bluesky': {
        const { username, password, baseUrl } = credentials

        if (!username || !password) {
          throw createError({
            statusCode: 400,
            statusMessage: 'Bluesky requires username and password'
          })
        }

        const service = normalizeServiceUrl(baseUrl)
        await assertPublicServiceUrl(service)
        try {
          const { AtpAgent } = await import('@atproto/api')
          const agent = new AtpAgent({ service })
          await agent.login({ identifier: username, password })

          const profile = await agent.getProfile({ actor: username });
          const picture = profile.data.avatar || '';


          accountInfo = {
            id: agent.session!.did,
            name: username,
            username,
            accessToken: password,
            baseUrl: service,
            picture
          }
        } catch (error) {
          log.error({ message: 'Bluesky authentication failed', platform, error })
          throw createError({
            statusCode: 401,
            statusMessage: `Bluesky authentication failed: ${error instanceof Error ? error.message : String(error)}`
          })
        }
        break
      }

      case 'devto': {
        const { apiKey } = credentials

        if (!apiKey) {
          throw createError({
            statusCode: 400,
            statusMessage: 'Dev.to requires API key'
          })
        }

        try {
          const response = await fetch('https://dev.to/api/users/me', {
            headers: { 'api-key': apiKey }
          })

          if (!response.ok) {
            throw new Error('Invalid API key')
          }

          const userData = await response.json()
          accountInfo = {
            id: String(userData.id),
            name: userData.name || userData.username,
            accessToken: apiKey,
            username: userData.username,
            baseUrl: 'https://dev.to',
            picture: userData.profile_image
          }
        } catch (error) {
          log.error({ message: 'Dev.to authentication failed', platform, error })
          throw createError({
            statusCode: 401,
            statusMessage: 'Invalid Dev.to API key'
          })
        }
        break
      }

      case 'wordpress': {
        const { siteUrl, username, applicationPassword } = credentials

        if (!siteUrl || !username || !applicationPassword) {
          throw createError({
            statusCode: 400,
            statusMessage: 'WordPress requires site URL, username, and application password'
          })
        }

        const siteUrlError = await validatePublicSiteUrl(siteUrl)
        if (siteUrlError) {
          throw createError({ statusCode: 400, statusMessage: siteUrlError })
        }

        try {
          const authHeader = Buffer.from(`${username}:${applicationPassword}`).toString('base64')
          const response = await fetch(`${siteUrl}/wp-json/wp/v2/users/me`, {
            headers: { 'Authorization': `Basic ${authHeader}` }
          })

          if (!response.ok) {
            throw new Error('Invalid credentials')
          }

          const userData = await response.json()
          accountInfo = {
            id: String(userData.id),
            name: userData.name || username,
            accessToken: applicationPassword,
            username,
            baseUrl: siteUrl,
            picture: userData.avatar
          }
        } catch (error) {
          log.error({ message: 'WordPress authentication failed', platform, error })
          throw createError({
            statusCode: 401,
            statusMessage: 'Invalid WordPress credentials'
          })
        }
        break
      }

      default:
        throw createError({
          statusCode: 400,
          statusMessage: `Platform ${platform} does not support API key authentication`
        })
    }

    if (!accountInfo) {
      throw createError({
        statusCode: 500,
        statusMessage: 'Failed to validate credentials'
      })
    }

    const account = await socialMediaAccountService.createOrUpdateAccount({
      id: accountInfo.id,
      picture: accountInfo.picture,
      name: accountInfo.username,
      username: accountInfo.username,
      access_token: accountInfo.accessToken,
      baseUrl: accountInfo.baseUrl,
      user,
      businessId,
      businessOwnerUserId: access.data.ownerUserId,
      platformId: platform
    })

    log.info({ message: 'API key authentication successful', platform, accountId: account?.accountId })

    return {
      success: true,
      account: account ? sanitizeSocialMediaAccount(account) : account
    }

  } catch (error) {
    log.error({ message: 'API key authentication failed', error })

    throw createError({
      statusCode: (error as { statusCode?: number })?.statusCode || 500,
      statusMessage: (error as { statusMessage?: string })?.statusMessage || 'Authentication failed'
    })
  }
})
