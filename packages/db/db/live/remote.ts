import type { InferSelectModel } from 'drizzle-orm'
import { relations } from 'drizzle-orm'
import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { user } from '../auth/auth'
import { businessProfiles } from '../business/business'

/**
 * Cloud remote-control tables (Part B3).
 *
 * `live_remote_keys` holds only the SHA-256 hash of a dedicated,
 * rotatable streamer key (separate from the `x-api-key` used for REST).
 * The app dials out to `WS /api/v1/live/remote/app?key=<key>`, proves the
 * key with a challenge/salt HMAC handshake, then receives `request`
 * messages for ActionRegistry ops and `event` messages for tips.
 * `live_monitor_layouts` stores per-user saved monitor layouts (JSON).
 */
export const liveRemoteKeys = sqliteTable('live_remote_keys', {
  id: text('id').primaryKey(),
  businessId: text('business_id').notNull().references(() => businessProfiles.id, { onDelete: 'cascade' }),
  deviceId: text('device_id').notNull(),
  /** SHA-256 hex of the raw streamer key. The raw key is shown once. */
  keyHash: text('key_hash').notNull(),
  /**
   * AES-256-GCM encrypted raw key (publish-crypto), needed only to verify
   * the challenge/salt HMAC proof at handshake. Never returned by the API.
   */
  keyEncrypted: text('key_encrypted').notNull().default(''),
  createdAt: integer('created_at', { mode: 'timestamp' }).$defaultFn(() => new Date()).notNull(),
  expiresAt: integer('expires_at', { mode: 'timestamp' }),
  revokedAt: integer('revoked_at', { mode: 'timestamp' }),
  lastUsedAt: integer('last_used_at', { mode: 'timestamp' })
}, table => ({
  businessIdx: index('live_remote_keys_business_idx').on(table.businessId),
  keyHashIdx: index('live_remote_keys_key_hash_idx').on(table.keyHash)
}))

export const liveMonitorLayouts = sqliteTable('live_monitor_layouts', {
  businessId: text('business_id').notNull().references(() => businessProfiles.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  /** JSON: panes, device, preview on/off, role, tile order … */
  layout: text('layout').notNull().default('{}'),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).$defaultFn(() => new Date()).notNull()
}, table => ({
  pk: primaryKey({ columns: [table.businessId, table.userId] })
}))

export const liveRemoteKeysRelations = relations(liveRemoteKeys, ({ one }) => ({
  business: one(businessProfiles, {
    fields: [liveRemoteKeys.businessId],
    references: [businessProfiles.id]
  })
}))

export const liveMonitorLayoutsRelations = relations(liveMonitorLayouts, ({ one }) => ({
  business: one(businessProfiles, {
    fields: [liveMonitorLayouts.businessId],
    references: [businessProfiles.id]
  }),
  user: one(user, {
    fields: [liveMonitorLayouts.userId],
    references: [user.id]
  })
}))

/**
 * One-time handoffs for the MagicSync.dev browser connect flow
 * (`POST /api/v1/live/connect` → `POST /api/v1/live/connect/redeem`).
 *
 * The `apiKey` column stores the freshly created key in plaintext. That is
 * unavoidable: Better Auth hashes stored API keys, so the server cannot
 * recover the plaintext later. The row is therefore single-use with a
 * 5-minute TTL — it is deleted on redeem and on expiry, the `id` is a
 * 256-bit random hex string, and the key must never be written to a log.
 * See `packages/live/server/services/live-connect.service.ts`.
 */
export const liveConnectHandoffs = sqliteTable('live_connect_handoffs', {
  id: text('id').primaryKey(),
  keyId: text('key_id').notNull(),
  businessId: text('business_id').notNull().references(() => businessProfiles.id, { onDelete: 'cascade' }),
  businessName: text('business_name').notNull(),
  apiKey: text('api_key').notNull(),
  expectedState: text('expected_state').notNull(),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).$defaultFn(() => new Date()).notNull()
}, table => ({
  businessIdx: index('live_connect_handoffs_business_idx').on(table.businessId)
}))

export type LiveRemoteKey = InferSelectModel<typeof liveRemoteKeys>
export type LiveMonitorLayout = InferSelectModel<typeof liveMonitorLayouts>
export type LiveConnectHandoff = InferSelectModel<typeof liveConnectHandoffs>
