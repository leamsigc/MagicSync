import type { InferSelectModel } from 'drizzle-orm'
import { relations } from 'drizzle-orm'
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { user } from '../auth/auth'
import { businessProfiles } from '../business/business'

/**
 * Fan / tip tables (Part B1–B4).
 *
 * One fan page per business, addressed by a unique handle (`/f/[handle]`).
 * `settings` is JSON: currency, tip amounts, effects, media
 * price/seconds/moderated, subscriber tier allowances, message, accent,
 * font. Orders go `created -> capturing -> captured` with a 30-minute
 * deadline; a delivery is inserted on capture and pushed to the app over
 * the remote-control WebSocket. Subscriber allowances are fan-page
 * concerns only — they never touch SaaS billing plans.
 */
export const liveFanPages = sqliteTable('live_fan_pages', {
  id: text('id').primaryKey(),
  businessId: text('business_id').notNull().references(() => businessProfiles.id, { onDelete: 'cascade' }),
  handle: text('handle').notNull(),
  /** JSON: see `FanPageSettings` in packages/live/server/utils/live-fan-settings.ts */
  settings: text('settings').notNull().default('{}'),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  createdAt: integer('created_at', { mode: 'timestamp' }).$defaultFn(() => new Date()).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).$defaultFn(() => new Date()).notNull()
}, table => ({
  handleIdx: uniqueIndex('live_fan_pages_handle_idx').on(table.handle),
  businessIdx: index('live_fan_pages_business_idx').on(table.businessId),
  // One fan page per business (the owner/streamer). Migration 0018.
  businessUniqueIdx: uniqueIndex('live_fan_pages_business_unique_idx').on(table.businessId)
}))

export const liveOrderKinds = ['tip', 'effect', 'media', 'spin'] as const
export type LiveOrderKind = typeof liveOrderKinds[number]

export const liveOrderPayees = ['stripe', 'twitch', 'kick'] as const
export type LiveOrderPayee = typeof liveOrderPayees[number]

export const liveOrderStates = ['created', 'capturing', 'captured', 'failed', 'refunded'] as const
export type LiveOrderState = typeof liveOrderStates[number]

export const liveOrders = sqliteTable('live_orders', {
  id: text('id').primaryKey(),
  fanPageId: text('fan_page_id').notNull().references(() => liveFanPages.id, { onDelete: 'cascade' }),
  /** Better Auth user id of the viewer (session-authenticated writes only). */
  viewerId: text('viewer_id').notNull(),
  kind: text('kind', { enum: liveOrderKinds }).notNull(),
  amountCents: integer('amount_cents').notNull(),
  currency: text('currency').notNull(),
  payee: text('payee', { enum: liveOrderPayees }).notNull().default('stripe'),
  state: text('state', { enum: liveOrderStates }).notNull().default('created'),
  /** JSON: effectId / message / media url / seconds / paymentIntentId … */
  payload: text('payload').notNull().default('{}'),
  /** Capture deadline: created + 30 minutes. */
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  capturedAt: integer('captured_at', { mode: 'timestamp' }),
  createdAt: integer('created_at', { mode: 'timestamp' }).$defaultFn(() => new Date()).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).$defaultFn(() => new Date()).notNull()
}, table => ({
  fanPageIdx: index('live_orders_fan_page_idx').on(table.fanPageId),
  stateIdx: index('live_orders_state_idx').on(table.state),
  viewerIdx: index('live_orders_viewer_idx').on(table.viewerId)
}))

export const liveDeliveryStates = ['pending', 'sent', 'delivered', 'failed'] as const
export type LiveDeliveryState = typeof liveDeliveryStates[number]

export const liveDeliveries = sqliteTable('live_deliveries', {
  id: text('id').primaryKey(),
  orderId: text('order_id').notNull().references(() => liveOrders.id, { onDelete: 'cascade' }),
  deviceId: text('device_id').notNull(),
  state: text('state', { enum: liveDeliveryStates }).notNull().default('pending'),
  attempts: integer('attempts').notNull().default(0),
  lastError: text('last_error'),
  sentAt: integer('sent_at', { mode: 'timestamp' }),
  createdAt: integer('created_at', { mode: 'timestamp' }).$defaultFn(() => new Date()).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).$defaultFn(() => new Date()).notNull()
}, table => ({
  orderDeviceIdx: uniqueIndex('live_deliveries_order_device_idx').on(table.orderId, table.deviceId),
  stateIdx: index('live_deliveries_state_idx').on(table.state)
}))

/**
 * Monthly subscriber allowances, keyed (fan_page, viewer, kind, month).
 * Decremented only on successful capture — never on order creation.
 */
export const liveSubscriberAllowances = sqliteTable('live_subscriber_allowances', {
  fanPageId: text('fan_page_id').notNull().references(() => liveFanPages.id, { onDelete: 'cascade' }),
  viewerId: text('viewer_id').notNull(),
  kind: text('kind', { enum: liveOrderKinds }).notNull(),
  /** `YYYY-MM` (UTC). */
  month: text('month').notNull(),
  used: integer('used').notNull().default(0),
  limit: integer('limit').notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).$defaultFn(() => new Date()).notNull()
}, table => ({
  pk: primaryKey({ columns: [table.fanPageId, table.viewerId, table.kind, table.month] })
}))

export const liveFanCreditKinds = ['effect'] as const
export type LiveFanCreditKind = typeof liveFanCreditKinds[number]

/**
 * Viewer credits for effect "send packs" purchased on a fan page.
 * Keyed by (fan page, viewer, kind); balance is incremented on pack capture
 * and decremented atomically when a credit send is created.
 */
export const liveFanCredits = sqliteTable('live_fan_credits', {
  fanPageId: text('fan_page_id').notNull().references(() => liveFanPages.id, { onDelete: 'cascade' }),
  viewerId: text('viewer_id').notNull(),
  kind: text('kind', { enum: liveFanCreditKinds }).notNull().default('effect'),
  balance: integer('balance').notNull().default(0),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).$defaultFn(() => new Date()).notNull()
}, table => ({
  pk: primaryKey({ columns: [table.fanPageId, table.viewerId, table.kind] }),
  fanPageIdx: index('live_fan_credits_fan_page_idx').on(table.fanPageId)
}))

export const liveModerationStatuses = ['pending', 'approved', 'rejected'] as const
export type LiveModerationStatus = typeof liveModerationStatuses[number]

/** Media orders held for owner review when the fan page moderates media. */
export const liveModerationQueue = sqliteTable('live_moderation_queue', {
  id: text('id').primaryKey(),
  orderId: text('order_id').notNull().references(() => liveOrders.id, { onDelete: 'cascade' }),
  fanPageId: text('fan_page_id').notNull().references(() => liveFanPages.id, { onDelete: 'cascade' }),
  status: text('status', { enum: liveModerationStatuses }).notNull().default('pending'),
  note: text('note'),
  reviewedBy: text('reviewed_by').references(() => user.id, { onDelete: 'set null' }),
  reviewedAt: integer('reviewed_at', { mode: 'timestamp' }),
  createdAt: integer('created_at', { mode: 'timestamp' }).$defaultFn(() => new Date()).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).$defaultFn(() => new Date()).notNull()
}, table => ({
  fanPageIdx: index('live_moderation_queue_fan_page_idx').on(table.fanPageId),
  statusIdx: index('live_moderation_queue_status_idx').on(table.status)
}))

export const liveFanPagesRelations = relations(liveFanPages, ({ one, many }) => ({
  business: one(businessProfiles, {
    fields: [liveFanPages.businessId],
    references: [businessProfiles.id]
  }),
  orders: many(liveOrders),
  allowances: many(liveSubscriberAllowances),
  credits: many(liveFanCredits),
  moderationItems: many(liveModerationQueue)
}))

export const liveOrdersRelations = relations(liveOrders, ({ one, many }) => ({
  fanPage: one(liveFanPages, {
    fields: [liveOrders.fanPageId],
    references: [liveFanPages.id]
  }),
  deliveries: many(liveDeliveries)
}))

export type LiveFanPage = InferSelectModel<typeof liveFanPages>
export type LiveOrder = InferSelectModel<typeof liveOrders>
export type LiveDelivery = InferSelectModel<typeof liveDeliveries>
export type LiveSubscriberAllowance = InferSelectModel<typeof liveSubscriberAllowances>
export type LiveFanCredit = InferSelectModel<typeof liveFanCredits>
export type LiveModerationItem = InferSelectModel<typeof liveModerationQueue>
