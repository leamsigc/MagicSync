import { and, desc, eq, inArray } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { useDrizzle } from '#layers/BaseDB/server/utils/drizzle'
import { businessAccessService } from '#layers/BaseDB/server/services/business-access.service'
import { liveFanPages, livePlaceTags, livePlaces } from '#layers/BaseDB/db/schema'
import { resolveBusinessId, type LiveAuthContext } from '../utils/live-auth'
import { parseKmlPlaces } from '../utils/live-kml'

async function assertBusinessAccess(auth: LiveAuthContext, businessId: string, event?: H3Event) {
  if (auth.businessId && auth.businessId !== businessId) {
    throw createError({ statusCode: 403, statusMessage: 'API key is not scoped to this business' })
  }
  const access = await businessAccessService.resolve(auth.userId, businessId, event)
  if (!access.success || !access.data) throw createError({ statusCode: 404, statusMessage: 'Business not found' })
  return access.data
}

function parseJsonArray(value: string | null | undefined): unknown[] {
  try {
    const parsed = JSON.parse(value ?? '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch { return [] }
}

export function placeView(row: typeof livePlaces.$inferSelect, tags: string[] = []) {
  return {
    ...row,
    links: parseJsonArray(row.links),
    spots: parseJsonArray(row.spots),
    tags,
    planned: row.startsAt ? row.startsAt.getTime() > Date.now() : false
  }
}

export interface PlaceInput {
  lat?: number
  lng?: number
  name?: string
  date?: string | null
  text?: string | null
  links?: unknown[]
  picture?: string | null
  endDate?: string | null
  verified?: boolean
  spots?: unknown[]
  isPublic?: boolean
  startsAt?: string | Date | null
  endsAt?: string | Date | null
  tags?: string[]
}

function validateCoords(lat: unknown, lng: unknown) {
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    throw createError({ statusCode: 400, statusMessage: 'lat and lng are required numbers' })
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw createError({ statusCode: 400, statusMessage: 'lat/lng out of range' })
  }
}

function toDate(value: string | Date | null | undefined): Date | null {
  if (value === null || value === undefined || value === '') return null
  const d = value instanceof Date ? value : new Date(value)
  return Number.isNaN(d.getTime()) ? null : d
}

async function replaceTags(db: ReturnType<typeof useDrizzle>, placeId: string, tags: string[] | undefined) {
  await db.delete(livePlaceTags).where(eq(livePlaceTags.placeId, placeId))
  if (tags) {
    const unique = [...new Set(tags.map(t => t.trim().toLowerCase()).filter(Boolean))].slice(0, 20)
    for (const tag of unique) {
      await db.insert(livePlaceTags).values({ placeId, tag }).onConflictDoNothing()
    }
  }
}

async function loadTags(db: ReturnType<typeof useDrizzle>, placeIds: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>()
  if (!placeIds.length) return map
  const rows = await db.select().from(livePlaceTags).where(inArray(livePlaceTags.placeId, placeIds)).all()
  for (const row of rows) {
    const list = map.get(row.placeId) ?? []
    list.push(row.tag)
    map.set(row.placeId, list)
  }
  return map
}

export const livePlacesService = {
  async create(auth: LiveAuthContext, businessIdInput: string | undefined, input: PlaceInput, event?: H3Event) {
    const businessId = resolveBusinessId(auth, businessIdInput)
    await assertBusinessAccess(auth, businessId, event)
    validateCoords(input.lat, input.lng)
    if (!input.name?.trim()) throw createError({ statusCode: 400, statusMessage: 'name is required' })
    const db = useDrizzle()
    const now = new Date()
    const id = crypto.randomUUID()
    await db.insert(livePlaces).values({
      id,
      businessId,
      lat: input.lat!,
      lng: input.lng!,
      name: input.name.trim(),
      date: input.date ?? null,
      text: input.text ?? null,
      links: JSON.stringify(input.links ?? []),
      picture: input.picture ?? null,
      endDate: input.endDate ?? null,
      verified: input.verified ?? false,
      spots: JSON.stringify(input.spots ?? []),
      isPublic: input.isPublic ?? false,
      startsAt: toDate(input.startsAt),
      endsAt: toDate(input.endsAt),
      createdAt: now,
      updatedAt: now
    })
    await replaceTags(db, id, input.tags)
    return placeView((await db.select().from(livePlaces).where(eq(livePlaces.id, id)).get())!, input.tags ?? [])
  },

  async list(auth: LiveAuthContext, businessIdInput: string | undefined, event?: H3Event) {
    const businessId = resolveBusinessId(auth, businessIdInput)
    await assertBusinessAccess(auth, businessId, event)
    const db = useDrizzle()
    const rows = await db.select().from(livePlaces).where(eq(livePlaces.businessId, businessId)).orderBy(desc(livePlaces.createdAt)).all()
    const tags = await loadTags(db, rows.map(r => r.id))
    return rows.map(r => placeView(r, tags.get(r.id) ?? []))
  },

  async update(auth: LiveAuthContext, placeId: string, input: PlaceInput, event?: H3Event) {
    const db = useDrizzle()
    const current = await db.select().from(livePlaces).where(eq(livePlaces.id, placeId)).get()
    if (!current) throw createError({ statusCode: 404, statusMessage: 'Place not found' })
    await assertBusinessAccess(auth, current.businessId, event)
    if (input.lat !== undefined || input.lng !== undefined) validateCoords(input.lat ?? current.lat, input.lng ?? current.lng)
    const patch: Partial<typeof livePlaces.$inferInsert> = { updatedAt: new Date() }
    if (input.lat !== undefined) patch.lat = input.lat
    if (input.lng !== undefined) patch.lng = input.lng
    if (input.name !== undefined) patch.name = input.name.trim() || current.name
    if (input.date !== undefined) patch.date = input.date
    if (input.text !== undefined) patch.text = input.text
    if (input.links !== undefined) patch.links = JSON.stringify(input.links)
    if (input.picture !== undefined) patch.picture = input.picture
    if (input.endDate !== undefined) patch.endDate = input.endDate
    if (input.verified !== undefined) patch.verified = input.verified
    if (input.spots !== undefined) patch.spots = JSON.stringify(input.spots)
    if (input.isPublic !== undefined) patch.isPublic = input.isPublic
    if (input.startsAt !== undefined) patch.startsAt = toDate(input.startsAt)
    if (input.endsAt !== undefined) patch.endsAt = toDate(input.endsAt)
    await db.update(livePlaces).set(patch).where(eq(livePlaces.id, placeId))
    if (input.tags !== undefined) await replaceTags(db, placeId, input.tags)
    const updated = await db.select().from(livePlaces).where(eq(livePlaces.id, placeId)).get()
    return placeView(updated!, input.tags ?? (await loadTags(db, [placeId])).get(placeId) ?? [])
  },

  async remove(auth: LiveAuthContext, placeId: string, event?: H3Event) {
    const db = useDrizzle()
    const current = await db.select().from(livePlaces).where(eq(livePlaces.id, placeId)).get()
    if (!current) throw createError({ statusCode: 404, statusMessage: 'Place not found' })
    await assertBusinessAccess(auth, current.businessId, event)
    await db.delete(livePlaces).where(eq(livePlaces.id, placeId))
    return { id: placeId, deleted: true }
  },

  /** Publish/unpublish: public places appear on the public /t/[handle] map. */
  async publish(auth: LiveAuthContext, placeId: string, isPublic: boolean, event?: H3Event) {
    const db = useDrizzle()
    const current = await db.select().from(livePlaces).where(eq(livePlaces.id, placeId)).get()
    if (!current) throw createError({ statusCode: 404, statusMessage: 'Place not found' })
    await assertBusinessAccess(auth, current.businessId, event)
    await db.update(livePlaces).set({ isPublic, updatedAt: new Date() }).where(eq(livePlaces.id, placeId))
    return { id: placeId, isPublic }
  },

  async importKml(auth: LiveAuthContext, businessIdInput: string | undefined, xml: string, event?: H3Event) {
    const businessId = resolveBusinessId(auth, businessIdInput)
    await assertBusinessAccess(auth, businessId, event)
    const parsed = parseKmlPlaces(xml)
    const db = useDrizzle()
    const now = new Date()
    for (const place of parsed) {
      await db.insert(livePlaces).values({
        id: crypto.randomUUID(),
        businessId,
        lat: place.lat,
        lng: place.lng,
        name: place.name,
        text: place.text,
        links: '[]',
        spots: '[]',
        isPublic: false,
        createdAt: now,
        updatedAt: now
      })
    }
    return { imported: parsed.length }
  },

  /** Public: places for a fan-page handle (published only, with tags/filters). */
  async publicList(handle: string, filters: { tag?: string, planned?: boolean, verified?: boolean } = {}) {
    const db = useDrizzle()
    const page = await db.select().from(liveFanPages).where(eq(liveFanPages.handle, handle)).get()
    if (!page || !page.enabled) throw createError({ statusCode: 404, statusMessage: 'Fan page not found' })
    const rows = await db.select().from(livePlaces)
      .where(and(eq(livePlaces.businessId, page.businessId), eq(livePlaces.isPublic, true)))
      .orderBy(desc(livePlaces.createdAt)).all()
    const tags = await loadTags(db, rows.map(r => r.id))
    let views = rows.map(r => placeView(r, tags.get(r.id) ?? []))
    if (filters.tag) views = views.filter(v => v.tags.includes(filters.tag!.toLowerCase()))
    if (filters.planned !== undefined) views = views.filter(v => v.planned === filters.planned)
    if (filters.verified !== undefined) views = views.filter(v => v.verified === filters.verified)
    return { handle: page.handle, places: views }
  }
}
