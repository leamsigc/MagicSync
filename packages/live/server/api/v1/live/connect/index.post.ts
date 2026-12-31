import { apiKeyService } from '#layers/BaseAuth/server/services/api-key.service'
import { businessOrgService } from '#layers/BaseAuth/server/services/business-org.service'
import { accessErrorStatus, requireBusinessOwner } from '#layers/BaseDB/server/utils/business-access'
import { liveConnectService } from '#layers/BaseLive/server/services/live-connect.service'
import { generateState, isValidStateHex } from '#layers/BaseLive/server/utils/live-connect-handoff'

/**
 * Browser connect, step 1: create an API key for the picked business and
 * stash it behind a one-time handoff. The key is NEVER returned here (and
 * never put in a URL or a log) — the app redeems the handoff via
 * `POST /api/v1/live/connect/redeem` after the `magicsync://connect`
 * deep link returns. Session-only: the live middleware accepts sessions
 * and API keys, but `checkUserIsLogin` below rejects API-key callers.
 *
 * Body: `{ businessId, name?, expiresIn?, state? }`. `name` defaults to
 * "MagicSync Live" and `expiresIn` to 90 days. `state` is the
 * app-generated 32-byte hex string from the picker's query string; when
 * omitted, one is generated and returned so the caller can deep-link with
 * it. The connected-platforms snapshot of `api-keys/create.post.ts` is
 * deliberately skipped — it is not part of this contract.
 */
export default defineEventHandler(async (event) => {
  const user = await checkUserIsLogin(event)

  const body = await readBody(event)
  const { businessId, name, expiresIn, state } = body ?? {}

  if (!businessId) {
    throw createError({ statusCode: 400, statusMessage: 'Business ID is required' })
  }
  if (state !== undefined && !isValidStateHex(state)) {
    throw createError({ statusCode: 400, statusMessage: 'state must be a 32-byte hex string' })
  }

  const access = await requireBusinessOwner(event, user.id, businessId)
  if (!access.success || !access.data) {
    throw createError({ statusCode: accessErrorStatus(access.code), statusMessage: access.error })
  }

  let org = await businessOrgService.getOrgForBusiness(event, businessId)
  if (!org) {
    org = await businessOrgService.getOrCreateOrgForBusiness(event, businessId)
  }
  if (!org) {
    throw createError({ statusCode: 500, statusMessage: 'Failed to get or create organization' })
  }

  const apiKey = await apiKeyService.createApiKey(
    event,
    org.id,
    name || 'MagicSync Live',
    typeof expiresIn === 'number' && expiresIn > 0 ? expiresIn : 90 * 24 * 60 * 60,
    user.id
  )

  const expectedState = state ?? generateState()
  const handoff = await liveConnectService.createHandoff({
    keyId: apiKey.id,
    businessId,
    businessName: access.data.business.name,
    apiKey: apiKey.key,
    expectedState
  })

  return {
    handoffId: handoff.handoffId,
    businessId: handoff.businessId,
    businessName: handoff.businessName,
    keyId: handoff.keyId,
    expiresAt: handoff.expiresAt,
    ...(state === undefined ? { state: expectedState } : {})
  }
})
