/**
 * Pure construction of the live auth context from a verified API key.
 *
 * Better Auth org-scoped API keys (`configId: 'org-keys'`) have no
 * `user_id` column — the `apikey` row only carries `reference_id` (the
 * organization id). `apiKeyService.verifyApiKey` resolves the business
 * owner from that org and returns it as `ownerUserId`; `userId` comes back
 * empty. The live routes pass `auth.userId` into
 * `businessAccessService.resolve(userId, businessId)`, so an API-key caller
 * must act as the business owner — the same rule as
 * `packages/tools/server/utils/design-auth.ts`
 * (`ownerUserId ?? userId`). Without this every API-key call to `/accounts`,
 * `/sessions`, `/remote`, `/fan` or `/places` returned 404 "Business not
 * found" (found by the Pixel ↔ local-cloud E2E, 2027-01-02).
 */
export interface LiveApiKeyContext {
  userId?: string
  ownerUserId?: string
  businessId: string
  orgId: string
  keyId: string
}

export interface LiveAuthContextLike {
  userId: string
  businessId?: string
  orgId?: string
  keyId?: string
  via: 'api-key' | 'session'
}

export function liveAuthContextFromApiKey(
  context: LiveApiKeyContext
): LiveAuthContextLike {
  return {
    userId: context.ownerUserId || context.userId || '',
    businessId: context.businessId,
    orgId: context.orgId,
    keyId: context.keyId,
    via: 'api-key'
  }
}
