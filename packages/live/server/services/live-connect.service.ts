import { eq } from 'drizzle-orm'
import { useDrizzle } from '#layers/BaseDB/server/utils/drizzle'
import { liveConnectHandoffs } from '#layers/BaseDB/db/schema'
import {
  generateHandoffId,
  HANDOFF_TTL_MS,
  isHandoffExpired,
  statesMatch
} from '../utils/live-connect-handoff'

export interface CreateHandoffInput {
  keyId: string
  businessId: string
  businessName: string
  /** Plaintext key, single-use only. Never log this. */
  apiKey: string
  /** App-generated state the redeem call must echo back exactly. */
  expectedState: string
}

export interface HandoffCreated {
  handoffId: string
  businessId: string
  businessName: string
  keyId: string
  expiresAt: Date
}

export interface HandoffRedeemed {
  key: string
  businessId: string
  businessName: string
  keyId: string
}

/**
 * One-time handoffs for the browser connect flow.
 *
 * The plaintext key is stored only because Better Auth hashes stored API
 * keys and the server cannot recover it later. Rows are single-use with a
 * 5-minute TTL and are deleted on redeem or when found expired. A state
 * mismatch does NOT delete the row (a guessing attempt must not burn the
 * legitimate handoff). Never log `apiKey`.
 */
export const liveConnectService = {
  async createHandoff(input: CreateHandoffInput): Promise<HandoffCreated> {
    const now = new Date()
    const expiresAt = new Date(now.getTime() + HANDOFF_TTL_MS)
    const handoffId = generateHandoffId()
    await useDrizzle().insert(liveConnectHandoffs).values({
      id: handoffId,
      keyId: input.keyId,
      businessId: input.businessId,
      businessName: input.businessName,
      apiKey: input.apiKey,
      expectedState: input.expectedState,
      expiresAt,
      createdAt: now
    })
    return {
      handoffId,
      businessId: input.businessId,
      businessName: input.businessName,
      keyId: input.keyId,
      expiresAt
    }
  },

  async redeemHandoff(handoffId: string, state: string): Promise<HandoffRedeemed> {
    if (!handoffId || !state) {
      throw createError({ statusCode: 400, statusMessage: 'handoffId and state are required' })
    }
    const db = useDrizzle()
    const row = await db.select().from(liveConnectHandoffs).where(eq(liveConnectHandoffs.id, handoffId)).get()
    if (!row) {
      throw createError({ statusCode: 404, statusMessage: 'Handoff not found' })
    }
    if (isHandoffExpired(row.expiresAt, new Date())) {
      await db.delete(liveConnectHandoffs).where(eq(liveConnectHandoffs.id, handoffId))
      throw createError({ statusCode: 410, statusMessage: 'Handoff expired' })
    }
    if (!statesMatch(row.expectedState, state)) {
      throw createError({ statusCode: 403, statusMessage: 'State mismatch' })
    }
    // Single-use: delete before returning the key so a replay finds nothing.
    await db.delete(liveConnectHandoffs).where(eq(liveConnectHandoffs.id, handoffId))
    return {
      key: row.apiKey,
      businessId: row.businessId,
      businessName: row.businessName,
      keyId: row.keyId
    }
  }
}
