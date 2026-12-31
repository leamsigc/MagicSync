import { liveOrdersService } from '#layers/BaseLive/server/services/live-orders.service'
import { liveStripeService } from '#layers/BaseLive/server/services/live-stripe.service'
import { liveRemoteHub } from '#layers/BaseLive/server/services/live-remote-hub.service'

/**
 * Stripe webhook (public; signature-verified). `payment_intent.succeeded`
 * finalizes the matching order idempotently, then notifies fan-page SSE
 * subscribers. 503 when STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET unset.
 */
export default defineEventHandler(async (event) => {
  const signature = getHeader(event, 'stripe-signature')
  if (!signature) throw createError({ statusCode: 400, statusMessage: 'Missing stripe-signature header' })
  const rawBody = await readRawBody(event, false)
  const evt = await liveStripeService.verifyWebhook(rawBody ?? '', signature)
  if (evt.type === 'payment_intent.succeeded') {
    const intent = evt.data.object as { id: string, metadata?: Record<string, string> }
    const orderId = intent.metadata?.orderId
    if (orderId) {
      await liveOrdersService.finalizeCapture(orderId, intent.id)
      // Best-effort fan SSE ping: resolve the handle from the order's page.
      try {
        const { useDrizzle } = await import('#layers/BaseDB/server/utils/drizzle')
        const { liveOrders, liveFanPages } = await import('#layers/BaseDB/db/schema')
        const { eq } = await import('drizzle-orm')
        const db = useDrizzle()
        const order = await db.select().from(liveOrders).where(eq(liveOrders.id, orderId)).get()
        const page = order ? await db.select().from(liveFanPages).where(eq(liveFanPages.id, order.fanPageId)).get() : null
        if (page) liveRemoteHub.publishFanEvent(page.handle, { type: 'capture', orderId, amountCents: order!.amountCents })
      } catch { /* fan ping is best-effort */ }
    }
  }
  return { received: true }
})
