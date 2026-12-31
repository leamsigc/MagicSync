/**
 * Pure arithmetic/helpers for viewer effect-send credits
 * (`live_fan_credits`). The DB updates in live-orders.service stay atomic
 * (conditional UPDATE / upsert increment); these helpers document the
 * balance rules and are unit-testable without a database.
 */

export const LIVE_FAN_CREDIT_KIND = 'effect' as const
export type LiveFanCreditKind = typeof LIVE_FAN_CREDIT_KIND

export interface PackGrant {
  packId: string
  quantity: number
}

/**
 * Apply a pack purchase grant to an existing balance. Invalid quantities
 * leave the balance unchanged; balances never go negative.
 */
export function applyPackGrant(balance: number, quantity: number): number {
  const current = Number.isFinite(balance) && balance > 0 ? Math.floor(balance) : 0
  if (!Number.isInteger(quantity) || quantity <= 0) return current
  return current + quantity
}

/**
 * Consume one send credit. Returns the new balance, or null when the
 * viewer has none left (`No effect sends left`).
 */
export function consumeCredit(balance: number): number | null {
  if (!Number.isFinite(balance)) return null
  const whole = Math.floor(balance)
  if (whole <= 0) return null
  return whole - 1
}

/** Detect a pack-purchase order payload: requires a packId and positive quantity. */
export function packGrantFromPayload(payload: unknown): PackGrant | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null
  const record = payload as Record<string, unknown>
  const packId = typeof record.packId === 'string' ? record.packId.trim() : ''
  if (!packId) return null
  const quantity = typeof record.quantity === 'number' ? record.quantity : Number(record.quantity)
  if (!Number.isInteger(quantity) || quantity <= 0) return null
  return { packId, quantity }
}

export function isPackOrderPayload(payload: unknown): boolean {
  return packGrantFromPayload(payload) !== null
}
