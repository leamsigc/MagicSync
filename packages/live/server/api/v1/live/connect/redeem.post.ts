import { liveConnectService } from '#layers/BaseLive/server/services/live-connect.service'

/**
 * Browser connect, step 2: redeem a one-time handoff for its API key.
 * Public — the app calls this without a session after the deep link
 * returns. The `state` must match the app-generated state stored at
 * creation (403 on mismatch). Success returns the key ONCE and deletes
 * the handoff; expired handoffs are deleted and return 410; unknown ids
 * return 404. The key is never logged.
 */
export default defineEventHandler(async (event) => {
  const body = await readBody(event)
  const { handoffId, state } = body ?? {}

  if (!handoffId || !state) {
    throw createError({ statusCode: 400, statusMessage: 'handoffId and state are required' })
  }

  return liveConnectService.redeemHandoff(handoffId, state)
})
