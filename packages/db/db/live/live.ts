import type { InferSelectModel } from 'drizzle-orm'
import { relations } from 'drizzle-orm'
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { user } from '../auth/auth'
import { businessProfiles } from '../business/business'
import { socialMediaAccounts } from '../socialMedia/socialMedia'

/**
 * Live production tables for the MagicSync Live integration.
 *
 * A live session is the cloud-side mirror of a production on the phone/desktop
 * app. Destinations hold the ingest coordinates (Facebook live video id, RTMPS
 * URL and the encrypted stream key). Chat messages are a normalized, deduped
 * cache of the platform comment streams that feed the app and the OBS overlay.
 */
export const liveSessionStatuses = ['created', 'live', 'ended'] as const
export type LiveSessionStatus = typeof liveSessionStatuses[number]

export const liveSessions = sqliteTable('live_sessions', {
  id: text('id').primaryKey(),
  businessId: text('business_id').notNull().references(() => businessProfiles.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  /** Stream description supplied by the app / broadcast details. */
  description: text('description'),
  status: text('status', { enum: liveSessionStatuses }).notNull().default('created'),
  /** Free-form JSON: sport, teams, local session id, pitch, … */
  metadata: text('metadata'),
  /** Where the stream was broadcast from (snapshot taken at start/end). */
  locationLat: real('location_lat'),
  locationLng: real('location_lng'),
  locationLabel: text('location_label'),
  startedAt: integer('started_at', { mode: 'timestamp' }),
  endedAt: integer('ended_at', { mode: 'timestamp' }),
  createdAt: integer('created_at', { mode: 'timestamp' }).$defaultFn(() => new Date()).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).$defaultFn(() => new Date()).notNull()
}, table => ({
  businessIdx: index('live_sessions_business_idx').on(table.businessId),
  statusIdx: index('live_sessions_status_idx').on(table.status)
}))

export const liveDestinationPlatforms = ['facebook', 'youtube', 'instagram', 'tiktok', 'twitch', 'kick', 'custom'] as const
export type LiveDestinationPlatform = typeof liveDestinationPlatforms[number]

export const liveDestinationStatuses = ['pending', 'ready', 'live', 'error', 'ended'] as const
export type LiveDestinationStatus = typeof liveDestinationStatuses[number]

export const liveDestinations = sqliteTable('live_destinations', {
  id: text('id').primaryKey(),
  sessionId: text('session_id').notNull().references(() => liveSessions.id, { onDelete: 'cascade' }),
  platform: text('platform', { enum: liveDestinationPlatforms }).notNull(),
  socialAccountId: text('social_account_id').references(() => socialMediaAccounts.id, { onDelete: 'set null' }),
  accountName: text('account_name'),
  /** Platform live video / broadcast id used to read the comments. */
  liveVideoId: text('live_video_id'),
  /** Per-destination broadcast title/description (Broadcast Details). */
  title: text('title'),
  description: text('description'),
  /** Public URL of the live stream on the platform (watch page). */
  watchUrl: text('watch_url'),
  /** Public URL of the finished recording / VOD on the platform. */
  recordingUrl: text('recording_url'),
  thumbnailUrl: text('thumbnail_url'),
  /** When the destination was stopped. */
  endedAt: integer('ended_at', { mode: 'timestamp' }),
  rtmpUrl: text('rtmp_url').notNull(),
  /** AES-GCM ciphertext (publish-crypto). Never returned by the API. */
  streamKeyEncrypted: text('stream_key_encrypted'),
  status: text('status', { enum: liveDestinationStatuses }).notNull().default('pending'),
  lastError: text('last_error'),
  createdAt: integer('created_at', { mode: 'timestamp' }).$defaultFn(() => new Date()).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).$defaultFn(() => new Date()).notNull()
}, table => ({
  sessionIdx: index('live_destinations_session_idx').on(table.sessionId)
}))

export const liveChatMessages = sqliteTable('live_chat_messages', {
  id: text('id').primaryKey(),
  sessionId: text('session_id').notNull().references(() => liveSessions.id, { onDelete: 'cascade' }),
  platform: text('platform', { enum: liveDestinationPlatforms }).notNull(),
  externalId: text('external_id').notNull(),
  authorId: text('author_id'),
  authorName: text('author_name'),
  message: text('message').notNull(),
  /** Platform timestamp when available. */
  createdAt: integer('created_at', { mode: 'timestamp' }),
  receivedAt: integer('received_at', { mode: 'timestamp' }).$defaultFn(() => new Date()).notNull()
}, table => ({
  externalIdx: uniqueIndex('live_chat_messages_external_idx').on(table.sessionId, table.platform, table.externalId),
  sessionIdx: index('live_chat_messages_session_idx').on(table.sessionId, table.receivedAt)
}))

export const liveChatPollState = sqliteTable('live_chat_poll_state', {
  sessionId: text('session_id').notNull().references(() => liveSessions.id, { onDelete: 'cascade' }),
  platform: text('platform', { enum: liveDestinationPlatforms }).notNull(),
  /** Newest external comment id / timestamp seen by the poller. */
  cursor: text('cursor'),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).$defaultFn(() => new Date()).notNull()
}, table => ({
  pk: primaryKey({ columns: [table.sessionId, table.platform] })
}))

export const liveOverlayTokens = sqliteTable('live_overlay_tokens', {
  id: text('id').primaryKey(),
  sessionId: text('session_id').notNull().references(() => liveSessions.id, { onDelete: 'cascade' }),
  token: text('token').notNull(),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).$defaultFn(() => new Date()).notNull()
}, table => ({
  tokenIdx: uniqueIndex('live_overlay_tokens_token_idx').on(table.token)
}))

export const liveSessionsRelations = relations(liveSessions, ({ one, many }) => ({
  business: one(businessProfiles, {
    fields: [liveSessions.businessId],
    references: [businessProfiles.id]
  }),
  user: one(user, {
    fields: [liveSessions.userId],
    references: [user.id]
  }),
  destinations: many(liveDestinations),
  messages: many(liveChatMessages),
  overlayTokens: many(liveOverlayTokens),
  pollStates: many(liveChatPollState)
}))

export const liveDestinationsRelations = relations(liveDestinations, ({ one }) => ({
  session: one(liveSessions, {
    fields: [liveDestinations.sessionId],
    references: [liveSessions.id]
  }),
  socialAccount: one(socialMediaAccounts, {
    fields: [liveDestinations.socialAccountId],
    references: [socialMediaAccounts.id]
  })
}))

export type LiveSession = InferSelectModel<typeof liveSessions>
export type NewLiveSession = Omit<LiveSession, 'createdAt' | 'updatedAt'>
export type LiveDestination = InferSelectModel<typeof liveDestinations>
export type LiveChatMessage = InferSelectModel<typeof liveChatMessages>
export type LiveOverlayToken = InferSelectModel<typeof liveOverlayTokens>
