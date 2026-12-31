import Stripe from 'stripe'

/**
 * Stripe access for fan-tip captures.
 *
 * Same env gating as the auth layer (`packages/auth/lib/auth.ts`): the
 * client is created only when `STRIPE_SECRET_KEY` is set and webhooks are
 * accepted only when `STRIPE_WEBHOOK_SECRET` is set. Without keys the
 * fan page still renders and orders can be created (`created` state), but
 * capture returns 503 — nothing here pretends payments work.
 */
let client: Stripe | null | undefined

export function stripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY)
}

export function stripeWebhookConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET)
}

function getClient(): Stripe {
  if (client === undefined) {
    client = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY) : null
  }
  if (!client) throw createError({ statusCode: 503, statusMessage: 'Stripe is not configured' })
  return client
}

export const liveStripeService = {
  configured: stripeConfigured,

  async createPaymentIntent(input: { amountCents: number, currency: string, orderId: string, viewerId: string }) {
    const stripe = getClient()
    return stripe.paymentIntents.create({
      amount: input.amountCents,
      currency: input.currency.toLowerCase(),
      automatic_payment_methods: { enabled: true },
      metadata: { orderId: input.orderId, viewerId: input.viewerId, source: 'live-fan' }
    })
  },

  async confirmPaymentIntent(paymentIntentId: string) {
    const stripe = getClient()
    return stripe.paymentIntents.confirm(paymentIntentId)
  },

  async retrievePaymentIntent(paymentIntentId: string) {
    const stripe = getClient()
    return stripe.paymentIntents.retrieve(paymentIntentId)
  },

  async verifyWebhook(rawBody: string, signature: string): Promise<Stripe.Event> {
    if (!stripeWebhookConfigured()) {
      throw createError({ statusCode: 503, statusMessage: 'Stripe webhooks are not configured' })
    }
    const stripe = getClient()
    try {
      return stripe.webhooks.constructEvent(rawBody, signature, process.env.STRIPE_WEBHOOK_SECRET!)
    } catch {
      throw createError({ statusCode: 400, statusMessage: 'Invalid Stripe webhook signature' })
    }
  }
}
