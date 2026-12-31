import { and, desc, eq, gt, sql } from 'drizzle-orm'
import { getRequestURL, type H3Event } from 'h3'
import { useDrizzle } from '#layers/BaseDB/server/utils/drizzle'
import { businessAccessService } from '#layers/BaseDB/server/services/business-access.service'
import {
  liveDeliveries,
  liveFanCredits,
  liveFanPages,
  liveModerationQueue,
  liveOrders,
  liveSubscriberAllowances
} from '#layers/BaseDB/db/schema'
import { resolveBusinessId, type LiveAuthContext } from '../utils/live-auth'
import {
  currentMonthKey,
  findEffect,
  findPack,
  isFanOrderKind,
  parseFanSettings,
  type FanOrderKind,
  type FanPageSettings
} from '../utils/live-fan-settings'
import { normalizeFanMediaInput, type FanMediaPayload } from '../utils/live-media'
import { packGrantFromPayload } from '../utils/live-credits'
import { liveFanService } from './live-fan.service'
import { liveStripeService } from './live-stripe.service'
import { liveRemoteHub } from './live-remote-hub.service'

/** Capture deadline for every order: created + 30 minutes. */
export const ORDER_CAPTURE_DEADLINE_MS = 30 * 60 * 1000

async function assertBusinessAccess(auth: LiveAuthContext, businessId: string, event?: H3Event) {
  if (auth.businessId && auth.businessId !== businessId) {
    throw createError({ statusCode: 403, statusMessage: 'API key is not scoped to this business' })
  }
  const access = await businessAccessService.resolve(auth.userId, businessId, event)
  if (!access.success || !access.data) throw createError({ statusCode: 404, statusMessage: 'Business not found' })
  return access.data
}

function parsePayload(row: typeof liveOrders.$inferSelect): Record<string, unknown> {
  try { return JSON.parse(row.payload) as Record<string, unknown> } catch { return {} }
}

function configuredBaseUrl(): string | undefined {
  const raw = process.env.NUXT_APP_URL
    || process.env.NUXT_BASE_URL
    || process.env.BETTER_AUTH_URL
    || process.env.NUXT_BETTER_AUTH_URL
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim().replace(/\/+$/, '')
  return /^https?:\/\//i.test(trimmed) ? trimmed : undefined
}

/** Request origin first, then configured site URL, for absolute app URLs. */
function appBaseUrl(event?: H3Event): string | undefined {
  try {
    if (event) {
      const origin = getRequestURL(event).origin
      if (/^https?:\/\//i.test(origin)) return origin.replace(/\/+$/, '')
    }
  } catch { /* fall back to env */ }
  return configuredBaseUrl()
}

/** Only absolute http(s) URLs are sent to the app over the remote socket. */
function httpUrlForApp(value: unknown, baseUrl?: string): string | undefined {
  if (typeof value !== 'string') return undefined
  const raw = value.trim()
  if (!raw) return undefined
  if (/^https?:\/\//i.test(raw)) {
    try {
      const url = new URL(raw)
      return url.protocol === 'http:' || url.protocol === 'https:' ? raw : undefined
    } catch {
      return undefined
    }
  }
  if (!raw.startsWith('/') || raw.startsWith('//') || !baseUrl) return undefined
  try {
    const url = new URL(raw, baseUrl)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : undefined
  } catch {
    return undefined
  }
}

export function orderView(row: typeof liveOrders.$inferSelect) {
  return { ...row, payload: parsePayload(row) }
}

/**
 * Price an order from the fan page's own settings. The client never sets
 * the amount: tips must be one of `tipAmounts`, effects use their
 * configured price, media uses `media.priceCents`.
 */
export function priceOrder(settings: FanPageSettings, kind: FanOrderKind, effectId?: string, packId?: string): number {
  switch (kind) {
    case 'tip': {
      // Amount is chosen by the caller for tips — validated in create().
      return 0
    }
    case 'effect': {
      if (packId) {
        const pack = findPack(settings, packId)
        if (!pack) throw createError({ statusCode: 400, statusMessage: 'Unknown pack' })
        return pack.priceCents
      }
      const effect = effectId ? findEffect(settings, effectId) : undefined
      if (!effect) throw createError({ statusCode: 400, statusMessage: 'Unknown effect' })
      return effect.priceCents
    }
    case 'media':
      return settings.media.priceCents
    case 'spin':
      throw createError({ statusCode: 400, statusMessage: 'Spin orders are not purchasable yet' })
  }
}

export interface CreateOrderInput {
  kind: string
  amountCents?: number
  effectId?: string
  message?: string
  mediaUrl?: string
  mediaType?: string
  mediaTitle?: string
  thumbnailUrl?: string
  startSeconds?: number
  durationSeconds?: number
  seconds?: number
  payee?: string
  packId?: string
  useCredit?: boolean
}

export const liveOrdersService = {
  /**
   * Create an order in `created` state (+ PaymentIntent when Stripe is
   * configured). Never decrements allowances and never delivers — that
   * happens only in finalizeCapture().
   */
  async create(viewer: LiveAuthContext, handle: string, input: CreateOrderInput, event?: H3Event) {
    if (!isFanOrderKind(input.kind)) throw createError({ statusCode: 400, statusMessage: 'Invalid order kind' })
    const page = await liveFanService.getByHandle(handle)
    const settings = page.settings
    const db = useDrizzle()
    const now = new Date()
    const payee = (input.payee === 'twitch' || input.payee === 'kick' ? input.payee : 'stripe') as 'stripe' | 'twitch' | 'kick'

    // Credit send: consume one viewer credit atomically, capture immediately,
    // deliver the effect and never create a PaymentIntent.
    if (input.kind === 'effect' && input.useCredit) {
      if (input.packId) {
        throw createError({ statusCode: 400, statusMessage: 'Credit sends cannot be combined with a pack' })
      }
      const effect = input.effectId ? findEffect(settings, input.effectId) : undefined
      if (!effect) throw createError({ statusCode: 400, statusMessage: 'Unknown effect' })
      const [consumed] = await db.update(liveFanCredits)
        .set({ balance: sql`${liveFanCredits.balance} - 1`, updatedAt: now })
        .where(and(
          eq(liveFanCredits.fanPageId, page.id),
          eq(liveFanCredits.viewerId, viewer.userId),
          eq(liveFanCredits.kind, 'effect'),
          gt(liveFanCredits.balance, 0)
        ))
        .returning({ balance: liveFanCredits.balance })
      if (!consumed) throw createError({ statusCode: 400, statusMessage: 'No effect sends left' })
      const payload: Record<string, unknown> = { effectId: effect.id, credit: true }
      const row = {
        id: crypto.randomUUID(),
        fanPageId: page.id,
        viewerId: viewer.userId,
        kind: input.kind,
        amountCents: 0,
        currency: settings.currency,
        payee,
        state: 'captured' as const,
        payload: JSON.stringify(payload),
        expiresAt: new Date(now.getTime() + ORDER_CAPTURE_DEADLINE_MS),
        capturedAt: now,
        createdAt: now,
        updatedAt: now
      }
      await db.insert(liveOrders).values(row)
      await this.deliver(row.id)
      return orderView(row)
    }

    let amountCents: number
    const payload: Record<string, unknown> = {}

    if (input.kind === 'tip') {
      if (!Number.isInteger(input.amountCents) || !settings.tipAmounts.includes(input.amountCents!)) {
        throw createError({ statusCode: 400, statusMessage: 'amountCents must be one of the page tip amounts' })
      }
      amountCents = input.amountCents!
      if (input.message) payload.message = input.message.slice(0, 500)
    } else if (input.kind === 'effect') {
      if (input.packId) {
        const pack = findPack(settings, input.packId)
        if (!pack) throw createError({ statusCode: 400, statusMessage: 'Unknown pack' })
        amountCents = pack.priceCents
        payload.packId = pack.id
        payload.quantity = pack.quantity
        payload.label = pack.label
      } else {
        const effect = input.effectId ? findEffect(settings, input.effectId) : undefined
        if (!effect) throw createError({ statusCode: 400, statusMessage: 'Unknown effect' })
        amountCents = effect.priceCents
        payload.effectId = effect.id
        if (input.message) payload.message = input.message.slice(0, 500)
      }
    } else if (input.kind === 'media') {
      amountCents = settings.media.priceCents
      let mediaPayload: FanMediaPayload
      try {
        mediaPayload = normalizeFanMediaInput({
          mediaType: input.mediaType,
          mediaUrl: input.mediaUrl,
          thumbnailUrl: input.thumbnailUrl,
          mediaTitle: input.mediaTitle,
          startSeconds: input.startSeconds,
          durationSeconds: input.durationSeconds,
          seconds: input.seconds,
          message: input.message
        }, {
          handle: page.handle,
          baseUrl: appBaseUrl(event),
          maxSeconds: settings.media.seconds
        })
      } catch (error) {
        throw createError({
          statusCode: 400,
          statusMessage: error instanceof Error ? error.message : 'Invalid media payload'
        })
      }
      Object.assign(payload, mediaPayload)
    } else {
      amountCents = priceOrder(settings, input.kind, input.effectId)
    }

    const row = {
      id: crypto.randomUUID(),
      fanPageId: page.id,
      viewerId: viewer.userId,
      kind: input.kind,
      amountCents,
      currency: settings.currency,
      payee,
      state: 'created' as const,
      payload: JSON.stringify(payload),
      expiresAt: new Date(now.getTime() + ORDER_CAPTURE_DEADLINE_MS),
      createdAt: now,
      updatedAt: now
    }
    await db.insert(liveOrders).values(row)
    // PaymentIntent when Stripe is configured; otherwise the order waits
    // in `created` and capture reports 503 (no fake success).
    if (row.payee === 'stripe' && liveStripeService.configured()) {
      try {
        const intent = await liveStripeService.createPaymentIntent({
          amount: amountCents,
          currency: settings.currency,
          orderId: row.id,
          viewerId: viewer.userId
        })
        payload.paymentIntentId = intent.id
        await db.update(liveOrders).set({ payload: JSON.stringify(payload), updatedAt: new Date() }).where(eq(liveOrders.id, row.id))
        return { ...orderView({ ...row, payload: JSON.stringify(payload) }), clientSecret: intent.client_secret, paymentIntentId: intent.id }
      } catch {
        return orderView(row)
      }
    }
    return orderView(row)
  },

  /**
   * `created -> capturing`: confirm the PaymentIntent server-side. A
   * `succeeded` result finalizes immediately; `requires_action` etc. wait
   * for the webhook.
   */
  async capture(viewer: LiveAuthContext, orderId: string) {
    const db = useDrizzle()
    const row = await db.select().from(liveOrders).where(eq(liveOrders.id, orderId)).get()
    if (!row) throw createError({ statusCode: 404, statusMessage: 'Order not found' })
    if (row.viewerId !== viewer.userId) throw createError({ statusCode: 403, statusMessage: 'Order belongs to another viewer' })
    if (row.state === 'captured') return orderView(row)
    if (row.state !== 'created') throw createError({ statusCode: 409, statusMessage: `Order is ${row.state}` })
    if (row.expiresAt.getTime() < Date.now()) throw createError({ statusCode: 410, statusMessage: 'Capture deadline (30 minutes) has passed' })
    if (row.payee !== 'stripe') throw createError({ statusCode: 400, statusMessage: `Capture via ${row.payee} is not supported yet` })
    const payload = parsePayload(row)
    const paymentIntentId = typeof payload.paymentIntentId === 'string' ? payload.paymentIntentId : null
    if (!paymentIntentId) throw createError({ statusCode: 503, statusMessage: 'No payment intent for this order — Stripe may not be configured' })
    await db.update(liveOrders).set({ state: 'capturing', updatedAt: new Date() }).where(eq(liveOrders.id, row.id))
    const intent = await liveStripeService.confirmPaymentIntent(paymentIntentId)
    if (intent.status === 'succeeded') return this.finalizeCapture(row.id, intent.id)
    return orderView({ ...row, state: 'capturing' })
  },

  /** Idempotent capture finalization: used by capture() and the webhook. */
  async finalizeCapture(orderId: string, paymentIntentId?: string) {
    const db = useDrizzle()
    const row = await db.select().from(liveOrders).where(eq(liveOrders.id, orderId)).get()
    if (!row) throw createError({ statusCode: 404, statusMessage: 'Order not found' })
    if (row.state === 'captured') return orderView(row) // idempotent
    const now = new Date()
    const payload = parsePayload(row)
    if (paymentIntentId) payload.paymentIntentId = paymentIntentId
    await db.update(liveOrders).set({ state: 'captured', capturedAt: now, updatedAt: now }).where(eq(liveOrders.id, row.id))

    // Pack purchase: grant effect send credits, do not deliver a tip event.
    const packGrant = packGrantFromPayload(payload)
    if (packGrant) {
      await db.insert(liveFanCredits).values({
        fanPageId: row.fanPageId,
        viewerId: row.viewerId,
        kind: 'effect',
        balance: packGrant.quantity,
        updatedAt: now
      }).onConflictDoUpdate({
        target: [liveFanCredits.fanPageId, liveFanCredits.viewerId, liveFanCredits.kind],
        set: { balance: sql`${liveFanCredits.balance} + ${packGrant.quantity}`, updatedAt: now }
      })
      await db.update(liveOrders).set({ payload: JSON.stringify(payload), updatedAt: now }).where(eq(liveOrders.id, row.id))
      return orderView({ ...row, state: 'captured', capturedAt: now, payload: JSON.stringify(payload), updatedAt: now })
    }

    const page = await db.select().from(liveFanPages).where(eq(liveFanPages.id, row.fanPageId)).get()
    const settings = page ? parseFanSettings(page.settings) : null
    // Subscriber allowance: decrement only on successful capture.
    await this.consumeAllowance(row.fanPageId, row.viewerId, row.kind, settings)
    if (row.kind === 'media' && settings?.media.moderated) {
      // Moderated media waits for owner approval before delivery.
      await db.insert(liveModerationQueue).values({
        id: crypto.randomUUID(),
        orderId: row.id,
        fanPageId: row.fanPageId,
        status: 'pending',
        createdAt: now,
        updatedAt: now
      }).onConflictDoNothing?.()
      await db.update(liveOrders).set({ payload: JSON.stringify(payload), updatedAt: now }).where(eq(liveOrders.id, row.id))
      return orderView({ ...row, state: 'captured', capturedAt: now, payload: JSON.stringify(payload), updatedAt: now })
    }
    await db.update(liveOrders).set({ payload: JSON.stringify(payload), updatedAt: now }).where(eq(liveOrders.id, row.id))
    await this.deliver(row.id)
    return orderView({ ...row, state: 'captured', capturedAt: now, payload: JSON.stringify(payload), updatedAt: now })
  },

  /** Viewer's effect-send credit balance for a fan page. */
  async getCredits(viewer: LiveAuthContext, handle: string) {
    const page = await liveFanService.getByHandle(handle)
    const db = useDrizzle()
    const row = await db.select().from(liveFanCredits)
      .where(and(
        eq(liveFanCredits.fanPageId, page.id),
        eq(liveFanCredits.viewerId, viewer.userId),
        eq(liveFanCredits.kind, 'effect')
      ))
      .get()
    return { effect: row?.balance ?? 0 }
  },

  /**
   * Insert a delivery per connected device and push the tip event over
   * the remote-control WebSocket. Devices come from the hub (live, in
   * memory); when none are connected the delivery rows stay `pending`.
   */
  async deliver(orderId: string) {
    const db = useDrizzle()
    const row = await db.select().from(liveOrders).where(eq(liveOrders.id, orderId)).get()
    if (!row) return 0
    const payload = parsePayload(row)
    // Pack purchases grant credits; they are never a tip/effect delivery.
    if (packGrantFromPayload(payload)) return 0
    if (typeof payload.packId === 'string' && payload.packId.trim()) return 0
    const page = await db.select().from(liveFanPages).where(eq(liveFanPages.id, row.fanPageId)).get()
    if (!page) return 0
    const settings = parseFanSettings(page.settings)
    const connected = liveRemoteHub.listConnected(page.businessId)
    const payloadEffectId = typeof payload.effectId === 'string' ? payload.effectId : null
    const effectId = payloadEffectId ?? (row.kind === 'tip' ? 'tip' : row.kind)
    const effect = payloadEffectId ? findEffect(settings, payloadEffectId) : undefined
    const baseUrl = configuredBaseUrl()
    const mediaUrl = httpUrlForApp(payload.mediaUrl, baseUrl)
    const thumbnailUrl = httpUrlForApp(payload.thumbnailUrl, baseUrl)
    const audioUrl = effect?.audioUrl ? httpUrlForApp(effect.audioUrl, baseUrl) : undefined
    const quantity = typeof payload.quantity === 'number' && Number.isFinite(payload.quantity)
      ? payload.quantity
      : undefined
    const reached = liveRemoteHub.pushTipEvent(page.businessId, {
      effectId,
      ...(typeof payload.message === 'string' ? { message: payload.message } : {}),
      amountMinor: row.amountCents,
      currency: row.currency,
      viewerHandle: row.viewerId,
      kind: row.kind,
      orderId: row.id,
      ...(mediaUrl !== undefined ? { mediaUrl } : {}),
      ...(typeof payload.mediaType === 'string' ? { mediaType: payload.mediaType } : {}),
      ...(thumbnailUrl !== undefined ? { thumbnailUrl } : {}),
      ...(typeof payload.seconds === 'number' ? { seconds: payload.seconds } : {}),
      ...(typeof payload.startSeconds === 'number' ? { startSeconds: payload.startSeconds } : {}),
      ...(effect ? { effectKind: effect.kind } : {}),
      ...(audioUrl !== undefined ? { audioUrl } : {}),
      ...(quantity !== undefined ? { quantity } : {})
    })
    const now = new Date()
    for (const device of connected) {
      await db.insert(liveDeliveries).values({
        id: crypto.randomUUID(),
        orderId: row.id,
        deviceId: device.deviceId,
        state: 'sent',
        attempts: 1,
        sentAt: now,
        createdAt: now,
        updatedAt: now
      }).onConflictDoUpdate({
        target: [liveDeliveries.orderId, liveDeliveries.deviceId],
        set: { state: 'sent', attempts: sql`${liveDeliveries.attempts} + 1`, sentAt: now, updatedAt: now }
      })
    }
    void reached
    return connected.length
  },

  async consumeAllowance(fanPageId: string, viewerId: string, kind: FanOrderKind, settings: FanPageSettings | null) {
    if (!settings) return
    const month = currentMonthKey()
    const db = useDrizzle()
    const rows = await db.select().from(liveSubscriberAllowances)
      .where(and(eq(liveSubscriberAllowances.fanPageId, fanPageId), eq(liveSubscriberAllowances.viewerId, viewerId), eq(liveSubscriberAllowances.kind, kind), eq(liveSubscriberAllowances.month, month)))
      .all()
    for (const row of rows) {
      if (row.used < row.limit) {
        await db.update(liveSubscriberAllowances).set({ used: row.used + 1, updatedAt: new Date() })
          .where(and(eq(liveSubscriberAllowances.fanPageId, fanPageId), eq(liveSubscriberAllowances.viewerId, viewerId), eq(liveSubscriberAllowances.kind, kind), eq(liveSubscriberAllowances.month, month)))
        return
      }
    }
    // No allowance row: the order was paid, so it always goes through —
    // allowances only cap free subscriber use (tracked when a row exists).
  },

  /** Grant a viewer the current-month allowances of a tier (subscriptions). */
  async subscribe(viewer: LiveAuthContext, handle: string, tierId: string) {
    const page = await liveFanService.getByHandle(handle)
    const tier = page.settings.subscriberTiers.find(t => t.id === tierId)
    if (!tier) throw createError({ statusCode: 400, statusMessage: 'Unknown subscriber tier' })
    const db = useDrizzle()
    const month = currentMonthKey()
    const now = new Date()
    for (const [kind, limit] of Object.entries(tier.allowances)) {
      if (!isFanOrderKind(kind)) continue
      await db.insert(liveSubscriberAllowances).values({
        fanPageId: page.id,
        viewerId: viewer.userId,
        kind,
        month,
        used: 0,
        limit,
        updatedAt: now
      }).onConflictDoUpdate({
        target: [liveSubscriberAllowances.fanPageId, liveSubscriberAllowances.viewerId, liveSubscriberAllowances.kind, liveSubscriberAllowances.month],
        set: { limit, updatedAt: now }
      })
    }
    return { handle, tier: tier.id, month, allowances: tier.allowances }
  },

  async listOrders(auth: LiveAuthContext, businessIdInput: string | undefined, event?: H3Event) {
    const businessId = resolveBusinessId(auth, businessIdInput)
    await assertBusinessAccess(auth, businessId, event)
    const db = useDrizzle()
    const pages = await db.select({ id: liveFanPages.id }).from(liveFanPages).where(eq(liveFanPages.businessId, businessId)).all()
    const rows: (typeof liveOrders.$inferSelect)[] = []
    for (const page of pages) {
      rows.push(...await db.select().from(liveOrders).where(eq(liveOrders.fanPageId, page.id)).orderBy(desc(liveOrders.createdAt)).limit(100).all())
    }
    return rows.map(orderView)
  },

  async moderationList(auth: LiveAuthContext, businessIdInput: string | undefined, event?: H3Event) {
    const businessId = resolveBusinessId(auth, businessIdInput)
    await assertBusinessAccess(auth, businessId, event)
    const db = useDrizzle()
    const pages = await db.select({ id: liveFanPages.id }).from(liveFanPages).where(eq(liveFanPages.businessId, businessId)).all()
    const items: (typeof liveModerationQueue.$inferSelect)[] = []
    for (const page of pages) {
      items.push(...await db.select().from(liveModerationQueue).where(eq(liveModerationQueue.fanPageId, page.id)).orderBy(desc(liveModerationQueue.createdAt)).limit(100).all())
    }
    return items
  },

  async moderationReview(auth: LiveAuthContext, itemId: string, decision: 'approved' | 'rejected', event?: H3Event) {
    const db = useDrizzle()
    const item = await db.select().from(liveModerationQueue).where(eq(liveModerationQueue.id, itemId)).get()
    if (!item) throw createError({ statusCode: 404, statusMessage: 'Moderation item not found' })
    const page = await db.select().from(liveFanPages).where(eq(liveFanPages.id, item.fanPageId)).get()
    if (!page) throw createError({ statusCode: 404, statusMessage: 'Fan page not found' })
    await assertBusinessAccess(auth, page.businessId, event)
    if (item.status !== 'pending') throw createError({ statusCode: 409, statusMessage: `Item already ${item.status}` })
    await db.update(liveModerationQueue).set({ status: decision, reviewedBy: auth.userId, reviewedAt: new Date(), updatedAt: new Date() }).where(eq(liveModerationQueue.id, itemId))
    if (decision === 'approved') await this.deliver(item.orderId)
    return { id: itemId, status: decision }
  }
}
