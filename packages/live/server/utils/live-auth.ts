import type { H3Event } from 'h3'
import { apiKeyService } from '#layers/BaseAuth/server/services/api-key.service'
import { resolveRequestSession } from '#layers/BaseAuth/server/utils/request-session'
import { liveAuthContextFromApiKey } from './live-auth-context'

/**
 * Auth context for the /api/v1/live surface.
 *
 * Accepts either a Better Auth session (web app) or an `x-api-key` (the
 * MagicSync Live app and other machine clients). API keys carry a business
 * scope; session callers pass the business explicitly and are checked against
 * the business access service by the route/service that needs it.
 */
export interface LiveAuthContext {
  userId: string
  businessId?: string
  orgId?: string
  keyId?: string
  via: 'api-key' | 'session'
}

const CONTEXT_KEY = 'liveAuth'

export async function requireLiveAuth(event: H3Event): Promise<LiveAuthContext> {
  const cached = (event.context as Record<string, unknown>)[CONTEXT_KEY] as LiveAuthContext | undefined
  if (cached) return cached

  const apiKey = getHeader(event, 'x-api-key')
  if (apiKey) {
    const result = await apiKeyService.verifyApiKey(apiKey)
    if (!result.success || !result.context) {
      throw createError({
        statusCode: result.error?.statusCode ?? 401,
        statusMessage: result.error?.message ?? 'Invalid API key'
      })
    }
    // Org-scoped keys carry no user_id; act as the verified business owner
    // (see live-auth-context.ts).
    const context: LiveAuthContext = liveAuthContextFromApiKey({
      userId: result.context.userId,
      ownerUserId: result.context.ownerUserId,
      businessId: result.context.businessId,
      orgId: result.context.orgId,
      keyId: result.context.keyId
    })
    ;(event.context as Record<string, unknown>)[CONTEXT_KEY] = context
    return context
  }

  const session = await resolveRequestSession(event)
  if (session?.user) {
    const context: LiveAuthContext = {
      userId: session.user.id,
      orgId: session.session.activeOrganizationId ?? undefined,
      via: 'session'
    }
    ;(event.context as Record<string, unknown>)[CONTEXT_KEY] = context
    return context
  }

  throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
}

/**
 * Resolve the business a live call operates on. API keys are pinned to their
 * business; session callers must pass one (body/query) and ownership is
 * verified by the route against the business access service.
 */
export function resolveBusinessId(auth: LiveAuthContext, explicit?: string | null): string {
  const businessId = auth.businessId ?? explicit ?? undefined
  if (!businessId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'businessId is required for session-authenticated live calls'
    })
  }
  return businessId
}
