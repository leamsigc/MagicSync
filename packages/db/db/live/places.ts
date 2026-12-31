import type { InferSelectModel } from 'drizzle-orm'
import { relations } from 'drizzle-orm'
import { index, integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { businessProfiles } from '../business/business'

/**
 * Travel / places tables (Part B5).
 *
 * `live_places` is one pin on the public `/t/[handle]` map: coordinates,
 * name, date, text, links (JSON), picture, end date, verified flag,
 * spots (JSON), public flag and a planned window (`starts_at`/`ends_at` —
 * a place with a future `starts_at` is "planned"). Tags live in
 * `live_place_tags` (many per place).
 */
export const livePlaces = sqliteTable('live_places', {
  id: text('id').primaryKey(),
  businessId: text('business_id').notNull().references(() => businessProfiles.id, { onDelete: 'cascade' }),
  lat: real('lat').notNull(),
  lng: real('lng').notNull(),
  name: text('name').notNull(),
  date: text('date'),
  text: text('text'),
  /** JSON array of link objects/strings. */
  links: text('links').notNull().default('[]'),
  picture: text('picture'),
  endDate: text('end_date'),
  verified: integer('verified', { mode: 'boolean' }).notNull().default(false),
  /** JSON array of spot objects/strings. */
  spots: text('spots').notNull().default('[]'),
  isPublic: integer('public', { mode: 'boolean' }).notNull().default(false),
  startsAt: integer('starts_at', { mode: 'timestamp' }),
  endsAt: integer('ends_at', { mode: 'timestamp' }),
  createdAt: integer('created_at', { mode: 'timestamp' }).$defaultFn(() => new Date()).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).$defaultFn(() => new Date()).notNull()
}, table => ({
  businessIdx: index('live_places_business_idx').on(table.businessId),
  publicIdx: index('live_places_public_idx').on(table.isPublic)
}))

export const livePlaceTags = sqliteTable('live_place_tags', {
  placeId: text('place_id').notNull().references(() => livePlaces.id, { onDelete: 'cascade' }),
  tag: text('tag').notNull()
}, table => ({
  pk: primaryKey({ columns: [table.placeId, table.tag] }),
  tagIdx: index('live_place_tags_tag_idx').on(table.tag)
}))

export const livePlacesRelations = relations(livePlaces, ({ one, many }) => ({
  business: one(businessProfiles, {
    fields: [livePlaces.businessId],
    references: [businessProfiles.id]
  }),
  tags: many(livePlaceTags)
}))

export const livePlaceTagsRelations = relations(livePlaceTags, ({ one }) => ({
  place: one(livePlaces, {
    fields: [livePlaceTags.placeId],
    references: [livePlaces.id]
  })
}))

export type LivePlace = InferSelectModel<typeof livePlaces>
export type LivePlaceTag = InferSelectModel<typeof livePlaceTags>
