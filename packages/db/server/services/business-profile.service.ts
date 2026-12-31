import type { H3Event } from 'h3'
import type { BusinessProfile } from '#layers/BaseDB/db/schema'
import type { GMBLocation } from '#layers/BaseDB/server/utils/googleMyBusiness'
import type {
  PaginatedResponse,
  PaginationOptions,
  QueryOptions,
  ServiceResponse
} from './types'
import type { BusinessProfileServiceType } from './interfaces'
import { and, eq, inArray, not, sql } from 'drizzle-orm'
import { parseJsonObject, toJsonString, coerceJsonObject } from '#layers/BaseShared/utils/json'
import { businessProfiles, contentArtifacts, contentItems, entityDetails, member, organization, pipelines, posts, publishConnections, socialMediaAccounts } from '#layers/BaseDB/db/schema'
import { useDrizzle } from '#layers/BaseDB/server/utils/drizzle'
import {
  createGMBClient,
  formatLocationForStorage

} from '#layers/BaseDB/server/utils/googleMyBusiness'
import {
  ValidationError
} from './types'
import { businessCorpusService } from './business-corpus.service'

export interface CreateBusinessProfileData {
  name: string
  description?: string
  address?: string
  phone?: string
  website?: string
  category?: string
  googleBusinessId?: string
}

export interface UpdateBusinessProfileData extends Partial<CreateBusinessProfileData> {
  isActive?: boolean
  safeMode?: boolean
}

/** A business row plus the caller's role on it, used by the directory/UI. */
export type BusinessProfileWithRole = BusinessProfile & { role: 'owner' | 'member' }

function businessIdFromOrgMetadata(metadata: unknown): string | undefined {
  try {
    const meta = parseJsonObject(toJsonString(metadata))
    return typeof meta.businessId === 'string' && meta.businessId ? meta.businessId : undefined
  } catch {
    return undefined
  }
}

function selectActiveBusiness(profiles: BusinessProfile[]): BusinessProfile | undefined {
  return profiles.find(profile => profile.isActive) ?? profiles[0]
}

/**
 * Paginate a combined business list only when the caller asked for a page.
 * With no pagination requested, return every row as a single page so
 * callers such as `GET /api/v1/business` (which has no paginator in the UI)
 * can activate any of the user's businesses, however many they own.
 */
function paginateBusinessList<T>(all: T[], pagination?: PaginationOptions) {
  if (!pagination) {
    return {
      data: all,
      pagination: { page: 1, limit: all.length, total: all.length, totalPages: all.length ? 1 : 0 }
    }
  }
  const page = pagination.page || 1
  const limit = pagination.limit || 10
  return {
    data: all.slice((page - 1) * limit, (page - 1) * limit + limit),
    pagination: { page, limit, total: all.length, totalPages: Math.ceil(all.length / limit) }
  }
}

export interface BusinessDeleteSocialAccount {
  id: string
  platform: string
  accountName: string
}

export interface BusinessDeleteTarget {
  id: string
  name: string
}

export interface BusinessDeletePreview {
  businessId: string
  businessName: string
  socialAccounts: BusinessDeleteSocialAccount[]
  availableTargets: BusinessDeleteTarget[]
  counts: {
    posts: number
    pipelines: number
    contentItems: number
    artifacts: number
    publishConnections: number
  }
}

export interface DeleteBusinessOptions {
  reassignSocialAccountsTo?: string
}

export class BusinessProfileService implements BusinessProfileServiceType {

  private db = useDrizzle()

  async create(userId: string, data: CreateBusinessProfileData): Promise<ServiceResponse<BusinessProfile>> {
    try {
      this.validateCreateData(data)

      const id = crypto.randomUUID()
      const now = dayjs.utc().toDate()

      const [profile] = await this.db.insert(businessProfiles).values({
        id,
        userId,
        ...data,
        isActive: true,
        createdAt: now,
        updatedAt: now
      }).returning()

      if (!profile) {
        return { success: false, error: 'Failed to create business profile' }
      }

      await businessCorpusService.seedDefaults(id, userId)

      return { success: true, data: profile }
    } catch (error) {
      if (error instanceof ValidationError) {
        return { success: false, error: error.message, code: error.code }
      }
      return { success: false, error: 'Failed to create business profile' }
    }
  }

  /**
   * Find a business profile by ID.
   *
   * Access is granted if the user is either:
   * 1. The direct owner (businessProfiles.userId === userId), OR
   * 2. A member of the business's organization (via better-auth org membership).
   *
   * The org membership check is skipped when `event` is omitted (e.g. internal calls).
   * When `event` is provided, it uses `useAuthApi` (auto-imported by Nuxt from
   * `#layers/BaseAuth/server/utils/useAuthApi`) to look up the org members list.
   */
  async findById(
    id: string,
    userId: string,
    event?: H3Event
  ): Promise<ServiceResponse<BusinessProfile>> {
    try {
      const [profile] = await this.db
        .select()
        .from(businessProfiles)
        .where(and(eq(businessProfiles.id, id), eq(businessProfiles.userId, userId)))
        .limit(1)

      if (profile) return { success: true, data: profile }

      // No direct owner match — fall back to org membership check if event is available.
      if (!event) {
        return { success: false, error: 'Business profile not found', code: 'NOT_FOUND' }
      }

      const entity = await this.db
        .select()
        .from(entityDetails)
        .where(and(
          eq(entityDetails.entityId, id),
          eq(entityDetails.entityType, 'business_details')
        ))
        .get()

      if (!entity) {
        return { success: false, error: 'Business profile not found', code: 'NOT_FOUND' }
      }

      const orgMetadata = coerceJsonObject(entity.details)
      const orgId = orgMetadata.organizationId as string | undefined
      if (!orgId) {
        return { success: false, error: 'Business profile not found', code: 'NOT_FOUND' }
      }

      // useAuthApi is auto-imported globally by Nuxt from
      // packages/auth/server/utils/useAuthApi — no static import needed.
      // eslint-disable-next-line @typescript-eslint/use-unknown-in-catch-variables
      const authApi = (useAuthApi as (e: H3Event) => ReturnType<typeof useAuthApi>)(event)
      const org = await authApi.getFullOrganization({ query: { organizationId: orgId } }).catch(() => null)

      if (!org) {
        return { success: false, error: 'Business profile not found', code: 'NOT_FOUND' }
      }

      const isMember = org.members.some((m: { userId: string }) => m.userId === userId)
      if (!isMember) {
        return { success: false, error: 'Business profile not found', code: 'NOT_FOUND' }
      }

      const [profileFromOrg] = await this.db
        .select()
        .from(businessProfiles)
        .where(eq(businessProfiles.id, id))
        .limit(1)

      if (!profileFromOrg) {
        return { success: false, error: 'Business profile not found', code: 'NOT_FOUND' }
      }

      return { success: true, data: profileFromOrg }
    } catch (error) {
      return { success: false, error: 'Failed to fetch business profile' }
    }
  }
  async findByIdOnly(id: string,): Promise<ServiceResponse<BusinessProfile>> {
    try {
      const [profile] = await this.db
        .select()
        .from(businessProfiles)
        .where(and(eq(businessProfiles.id, id)))
        .limit(1)

      if (!profile) {
        return { success: false, error: 'Business profile not found', code: 'NOT_FOUND' }
      }

      return { success: true, data: profile }
    } catch (error) {
      return { success: false, error: 'Failed to fetch business profile' }
    }
  }

  async findByUserId(userId: string, options: QueryOptions = {}): Promise<PaginatedResponse<BusinessProfile>> {
    try {
      const { pagination = { page: 1, limit: 10 } } = options
      const offset = ((pagination.page || 1) - 1) * (pagination.limit || 10)

      const profiles = await this.db
        .select()
        .from(businessProfiles)
        .where(eq(businessProfiles.userId, userId))
        .limit(pagination.limit || 10)
        .offset(offset)

      // Get total count for pagination
      const result = await this.db
        .select({ count: sql<number>`count(*)` })
        .from(businessProfiles)
        .where(eq(businessProfiles.userId, userId))

      const count = result[0]?.count ?? 0;

      return {
        success: true,
        data: profiles,
        pagination: {
          page: pagination.page || 1,
          limit: pagination.limit || 10,
          total: count,
          totalPages: Math.ceil(count / (pagination.limit || 10))
        }
      }
    } catch (error) {
      return { success: false, error: 'Failed to fetch business profiles' }
    }
  }

  async findAll(userId: string): Promise<ServiceResponse<BusinessProfile[]>> {
    try {
      const profiles = await this.db
        .select()
        .from(businessProfiles)
        .where(eq(businessProfiles.userId, userId))

      return { success: true, data: profiles }
    } catch (error) {
      return { success: false, error: 'Failed to fetch business profiles' }
    }
  }

  /** Internal scheduler read for the daily agent heartbeat. */
  async findAllForHeartbeat(): Promise<ServiceResponse<BusinessProfile[]>> {
    try {
      const profiles = await this.db
        .select()
        .from(businessProfiles)
        .where(eq(businessProfiles.isActive, true))
      return { success: true, data: profiles }
    } catch {
      return { success: false, error: 'Failed to fetch heartbeat businesses' }
    }
  }

  private async memberBusinessRoles(userId: string): Promise<Map<string, 'owner' | 'member'>> {
    const roles = new Map<string, 'owner' | 'member'>()
    const memberships = await this.db
      .select({ organizationId: member.organizationId, role: member.role })
      .from(member)
      .where(eq(member.userId, userId))
    if (memberships.length === 0) return roles

    const roleByOrgId = new Map(memberships.map(entry => [entry.organizationId, entry.role]))
    const orgs = await this.db
      .select({ id: organization.id, metadata: organization.metadata })
      .from(organization)
      .where(inArray(organization.id, memberships.map(entry => entry.organizationId)))

    for (const org of orgs) {
      const businessId = businessIdFromOrgMetadata(org.metadata)
      if (!businessId) continue
      roles.set(businessId, roleByOrgId.get(org.id) === 'owner' ? 'owner' : 'member')
    }
    return roles
  }

  /**
   * Find all businesses for a user, including org-membership businesses.
   */
  async findByUserIdWithMembership(userId: string, options: QueryOptions = {}): Promise<PaginatedResponse<BusinessProfileWithRole>> {
    try {
      // Owned businesses
      const owned = await this.db
        .select()
        .from(businessProfiles)
        .where(eq(businessProfiles.userId, userId))

      // Member via organization: member -> organization -> metadata.businessId
      const memberBusinessRoles = await this.memberBusinessRoles(userId)

      // Deduplicate and fetch member businesses not already owned
      const ownedIds = new Set(owned.map(b => b.id))
      const memberOnlyIds = [...memberBusinessRoles.keys()].filter(id => !ownedIds.has(id))
      let memberBusinesses: BusinessProfile[] = []
      if (memberOnlyIds.length) {
        memberBusinesses = await this.db
          .select()
          .from(businessProfiles)
          .where(inArray(businessProfiles.id, memberOnlyIds))
      }

      const all: BusinessProfileWithRole[] = [
        ...owned.map(business => ({ ...business, role: 'owner' as const })),
        ...memberBusinesses.map(business => ({
          ...business,
          role: memberBusinessRoles.get(business.id) ?? 'member' as const,
        })),
      ]
      // Unpaginated by default: return every owned + member business in one
      // page. Only slice when the caller explicitly passes pagination.
      const paged = paginateBusinessList(all, options.pagination)

      return {
        success: true,
        data: paged.data,
        pagination: paged.pagination
      }
    } catch (error) {
      return { success: false, error: 'Failed to fetch business profiles' } as PaginatedResponse<BusinessProfileWithRole>
    }
  }

  async findAllWithMembership(userId: string): Promise<ServiceResponse<BusinessProfile[]>> {
    const res = await this.findByUserIdWithMembership(userId)
    if (!res.success) return { success: false, error: res.error }
    return { success: true, data: res.data ?? [] }
  }

  async update(id: string, userId: string, data: UpdateBusinessProfileData): Promise<ServiceResponse<BusinessProfile>> {
    try {
      // Check if profile exists and belongs to user (owner-only, no org fallback)
      const existingResult = await this.findById(id, userId)
      if (!existingResult.success || !existingResult.data) {
        return { success: false, error: 'Business profile not found', code: 'NOT_FOUND' }
      }

      const [updated] = await this.db
        .update(businessProfiles)
        .set({
          ...data,
          updatedAt: dayjs.utc().toDate()
        })
        .where(and(eq(businessProfiles.id, id), eq(businessProfiles.userId, userId)))
        .returning()

      if (!updated) {
        return { success: false, error: 'Business profile not found', code: 'NOT_FOUND' }
      }

      return { success: true, data: updated }
    } catch (error) {
      return { success: false, error: 'Failed to update business profile' }
    }
  }

  /**
   * Like update() but skips the findById ownership check.
   * Use only when the caller already verified ownership.
   */
  async updateRaw(id: string, data: UpdateBusinessProfileData): Promise<ServiceResponse<BusinessProfile>> {
    try {
      const [updated] = await this.db
        .update(businessProfiles)
        .set({ ...data, updatedAt: dayjs.utc().toDate() })
        .where(eq(businessProfiles.id, id))
        .returning()

      return updated ? { success: true, data: updated } : { success: false, error: 'Business profile not found', code: '404' }
    } catch (error) {
      return { success: false, error: 'Failed to update business profile' }
    }
  }

  async updateAsBusinessOwner(id: string, data: UpdateBusinessProfileData): Promise<ServiceResponse<BusinessProfile>> {
    return this.updateRaw(id, data)
  }

  private async countRows(businessId: string): Promise<BusinessDeletePreview['counts']> {
    try {
      const [postRows, pipelineRows, contentRows, artifactRows, connectionRows] = await Promise.all([
        this.db.select({ count: sql<number>`count(*)` }).from(posts).where(eq(posts.businessId, businessId)),
        this.db.select({ count: sql<number>`count(*)` }).from(pipelines).where(eq(pipelines.businessId, businessId)),
        this.db.select({ count: sql<number>`count(*)` }).from(contentItems).where(eq(contentItems.businessId, businessId)),
        this.db.select({ count: sql<number>`count(*)` }).from(contentArtifacts).where(eq(contentArtifacts.businessId, businessId)),
        this.db.select({ count: sql<number>`count(*)` }).from(publishConnections).where(eq(publishConnections.businessId, businessId))
      ])
      return {
        posts: postRows[0]?.count ?? 0,
        pipelines: pipelineRows[0]?.count ?? 0,
        contentItems: contentRows[0]?.count ?? 0,
        artifacts: artifactRows[0]?.count ?? 0,
        publishConnections: connectionRows[0]?.count ?? 0
      }
    } catch {
      return { posts: 0, pipelines: 0, contentItems: 0, artifacts: 0, publishConnections: 0 }
    }
  }

  private async listBusinessSocialAccounts(businessId: string, userId: string): Promise<BusinessDeleteSocialAccount[]> {
    const rows = await this.db
      .select({ id: socialMediaAccounts.id, platform: socialMediaAccounts.platform, accountName: socialMediaAccounts.accountName })
      .from(socialMediaAccounts)
      .where(and(eq(socialMediaAccounts.businessId, businessId), eq(socialMediaAccounts.userId, userId)))
    return rows
  }

  private async listOwnedTargets(userId: string, excludeId: string): Promise<BusinessDeleteTarget[]> {
    const rows = await this.db
      .select({ id: businessProfiles.id, name: businessProfiles.name })
      .from(businessProfiles)
      .where(eq(businessProfiles.userId, userId))
    return rows.filter((row) => row.id !== excludeId)
  }

  private async applySocialReassignment(businessId: string, userId: string, target: string): Promise<void> {
    await this.db
      .update(socialMediaAccounts)
      .set({ businessId: target, updatedAt: dayjs.utc().toDate() })
      .where(and(eq(socialMediaAccounts.businessId, businessId), eq(socialMediaAccounts.userId, userId)))
  }

  private async cleanupBusinessLinks(businessId: string): Promise<void> {
    await this.db
      .delete(entityDetails)
      .where(and(eq(entityDetails.entityId, businessId), eq(entityDetails.entityType, 'business_details')))
  }

  private async promoteFallbackActive(userId: string, deletedWasActive: boolean): Promise<void> {
    if (!deletedWasActive) return
    const [fallback] = await this.db
      .select({ id: businessProfiles.id })
      .from(businessProfiles)
      .where(eq(businessProfiles.userId, userId))
      .limit(1)
    if (!fallback) return
    await this.db
      .update(businessProfiles)
      .set({ isActive: true, updatedAt: dayjs.utc().toDate() })
      .where(eq(businessProfiles.id, fallback.id))
  }

  private async validateReassignmentTarget(target: string, userId: string, excludeId: string): Promise<ServiceResponse<void>> {
    if (target === excludeId) {
      return { success: false, error: 'Target business not found', code: 'INVALID_TARGET' }
    }
    const targetOwned = await this.findById(target, userId)
    if (!targetOwned.data) {
      return { success: false, error: 'Target business not found', code: 'INVALID_TARGET' }
    }
    return { success: true, data: undefined as void }
  }

  private async resolveReassignment(
    businessId: string,
    userId: string,
    options: DeleteBusinessOptions
  ): Promise<ServiceResponse<{ accounts: BusinessDeleteSocialAccount[], target: string }>> {
    const accounts = await this.listBusinessSocialAccounts(businessId, userId)
    if (accounts.length === 0) {
      return { success: true, data: { accounts, target: businessId } }
    }
    const target = options.reassignSocialAccountsTo
    if (!target) {
      return { success: false, error: 'Move connected social accounts to another business first', code: 'REASSIGNMENT_REQUIRED' }
    }
    const targetCheck = await this.validateReassignmentTarget(target, userId, businessId)
    if (!targetCheck.success) return { success: false, error: targetCheck.error, code: targetCheck.code }
    return { success: true, data: { accounts, target } }
  }

  /** Safe Mode: require a manual release before Scheduled -> Published. */
  async getSafeMode(businessId: string, event?: H3Event): Promise<ServiceResponse<boolean>> {
    const ownerId = businessId
    // Safe Mode is a read for UI + publish gating; ownership is enforced by callers.
    const [profile] = await this.db
      .select({ safeMode: businessProfiles.safeMode })
      .from(businessProfiles)
      .where(eq(businessProfiles.id, ownerId))
      .limit(1)
    if (!profile) return { success: false, error: 'Business profile not found', code: 'NOT_FOUND' }
    void event
    return { success: true, data: profile.safeMode }
  }

  async setSafeMode(businessId: string, value: boolean, userId: string, event?: H3Event): Promise<ServiceResponse<boolean>> {
    const updated = await this.update(businessId, userId, { safeMode: value })
    if (!updated.success) return { success: false, error: updated.error, code: updated.code }
    void event
    return { success: true, data: value }
  }

  async getDeletePreview(id: string, userId: string): Promise<ServiceResponse<BusinessDeletePreview>> {
    try {
      const owned = await this.findById(id, userId)
      if (!owned.data) {
        return { success: false, error: 'Business profile not found', code: 'NOT_FOUND' }
      }
      const [socialAccounts, availableTargets, counts] = await Promise.all([
        this.listBusinessSocialAccounts(id, userId),
        this.listOwnedTargets(userId, id),
        this.countRows(id)
      ])
      return {
        success: true,
        data: {
          businessId: id,
          businessName: owned.data.name,
          socialAccounts,
          availableTargets,
          counts
        }
      }
    } catch {
      return { success: false, error: 'Failed to load delete preview' }
    }
  }

  async delete(id: string, userId: string, options: DeleteBusinessOptions = {}): Promise<ServiceResponse<void>> {
    try {
      const owned = await this.findById(id, userId)
      if (!owned.data) {
        return { success: false, error: 'Business profile not found', code: 'NOT_FOUND' }
      }
      const reassignment = await this.resolveReassignment(id, userId, options)
      if (!reassignment.success) {
        return { success: false, error: reassignment.error, code: reassignment.code }
      }
      if (!reassignment.data) {
        return { success: false, error: 'Failed to delete business profile' }
      }
      await this.runBusinessDelete(id, userId, owned.data, reassignment.data)
      return { success: true, data: undefined as void }
    } catch {
      return { success: false, error: 'Failed to delete business profile' }
    }
  }

  private async runBusinessDelete(
    id: string,
    userId: string,
    owned: BusinessProfile,
    reassignment: { accounts: BusinessDeleteSocialAccount[], target: string }
  ): Promise<void> {
    if (reassignment.accounts.length > 0) {
      await this.applySocialReassignment(id, userId, reassignment.target)
    }
    await this.cleanupBusinessLinks(id)
    const deleted = await this.db
      .delete(businessProfiles)
      .where(and(eq(businessProfiles.id, id), eq(businessProfiles.userId, userId)))
      .returning({ id: businessProfiles.id })
    if (!deleted.length) throw new Error('NOT_FOUND')
    await this.promoteFallbackActive(userId, owned.isActive ?? false)
  }

  /**
   * Like delete() but skips the findById ownership check.
   * Use only for admin operations where the caller already verified authorization.
   */
  async deleteRaw(id: string): Promise<ServiceResponse<void>> {
    try {
      const result = await this.db
        .delete(businessProfiles)
        .where(eq(businessProfiles.id, id))
        .returning()

      if (!result.length) {
        return { success: false, error: "Business profile not found", code: "404" }
      }

      return { success: true, data: undefined as void }
    } catch (error) {
      return { success: false, error: 'Failed to delete business profile' }
    }
  }
  async setActive(userId: string, data: { id: string, isActive: boolean }, event?: H3Event): Promise<ServiceResponse<BusinessProfile>> {
    try {
      const existingResult = await this.findById(data.id, userId, event)
      if (!existingResult.data) {
        return existingResult
      }

      const business = existingResult.data
      const isOwner = business.userId === userId

      // For members (not owner), don't update global isActive - just return business as active for this user session
      // Client manages activeBusinessId via useState, DB isActive is per-business not per-user
      if (!isOwner) {
        return { success: true, data: { ...business, isActive: true } as BusinessProfile }
      }

      const [updated] = await this.db
        .update(businessProfiles)
        .set({
          isActive: data.isActive,
          updatedAt: dayjs.utc().toDate()
        })
        .where(and(eq(businessProfiles.id, data.id), eq(businessProfiles.userId, userId)))
        .returning()
      // Update all others to false (only for owned businesses)
      await this.db
        .update(businessProfiles)
        .set({
          isActive: false,
          updatedAt: dayjs.utc().toDate()
        })
        .where(and(not(eq(businessProfiles.id, data.id)), eq(businessProfiles.userId, userId)))

      if (!updated) {
        return { success: false, error: 'Business profile not found', code: 'NOT_FOUND' }
      }

      return { success: true, data: updated }
    } catch (error) {
      return { success: false, error: 'Failed to update business profile' }
    }
  }
  async getActive(userId: string): Promise<ServiceResponse<BusinessProfile>> {
    try {
      const existingResult = await this.findByUserIdWithMembership(userId)
      if (!existingResult.data?.length) {
        return { success: false, error: 'No business profiles found', code: "404" }
      }

      return { success: true, data: selectActiveBusiness(existingResult.data)! }
    } catch (error) {
      return { success: false, error: 'Failed to fetch active business profile' }
    }
  }

  private validateCreateData(data: CreateBusinessProfileData): void {
    if (!data.name || data.name.trim().length === 0) {
      throw new ValidationError('Business name is required', 'name')
    }

    if (data.name.length > 255) {
      throw new ValidationError('Business name must be less than 255 characters', 'name')
    }

    if (data.website && !this.isValidUrl(data.website)) {
      throw new ValidationError('Invalid website URL', 'website')
    }

    if (data.phone && !this.isValidPhone(data.phone)) {
      throw new ValidationError('Invalid phone number format', 'phone')
    }
  }

  private isValidUrl(url: string): boolean {
    try {
      // websites can be with out the https://
      url = url.startsWith('https://') ? url : `https://${url}`
      new URL(url)
      return true
    } catch {
      return false
    }
  }

  private isValidPhone(phone: string): boolean {
    // Basic phone validation - can be enhanced based on requirements
    const phoneRegex = /^\+?[1-9]\d{0,15}$/
    return phoneRegex.test(phone.replace(/[\s\-()]/g, ''))
  }

  /**
   * Fetch and synchronize business profiles from Google My Business
   */
  async syncFromGMB(userId: string, accessToken: string): Promise<ServiceResponse<BusinessProfile[]>> {
    try {
      const gmbClient = createGMBClient(accessToken)

      // Get all GMB accounts
      const { accounts } = await gmbClient.getAccounts()
      const syncedProfiles: BusinessProfile[] = []

      for (const account of accounts) {
        // Get locations for each account
        const locations = await gmbClient.getLocations(account.name)

        for (const location of locations) {
          const formattedData = formatLocationForStorage(location)

          // Check if business already exists
          const [existingProfile] = await this.db
            .select()
            .from(businessProfiles)
            .where(and(
              eq(businessProfiles.userId, userId),
              eq(businessProfiles.googleBusinessId, formattedData.googleBusinessId)
            ))
            .limit(1)

          if (existingProfile) {
            // Update existing profile
            const updateResult = await this.update(existingProfile.id, userId, formattedData)
            if (updateResult.data) {
              syncedProfiles.push(updateResult.data!)
            }
          } else {
            // Create new profile
            const createResult = await this.create(userId, formattedData)
            if (createResult.data) {
              syncedProfiles.push(createResult.data!)
            }
          }
        }
      }

      return { success: true, data: syncedProfiles }
    } catch (error) {
      log.error({ message: 'Error syncing GMB profiles', error: String(error) })
      return { success: false, error: 'Failed to sync business profiles from Google My Business' }
    }
  }

  /**
   * Get GMB location details for a business profile.
   *
   * @param business  Optional pre-fetched business. If provided, skips the internal findById call.
   */
  async getGMBLocationDetails(
    businessId: string,
    userId: string,
    accessToken: string,
    business?: BusinessProfile
  ): Promise<ServiceResponse<GMBLocation>> {
    try {
      const profile = business ?? (await this.findById(businessId, userId))?.data
      if (!profile) {
        return { success: false, error: 'Business profile not found', code: '404' }
      }

      if (!profile.googleBusinessId) {
        return { success: false, error: 'Business profile is not connected to Google My Business', code: 'NOT_CONNECTED' }
      }

      const gmbClient = createGMBClient(accessToken)
      const location = await gmbClient.getLocation(profile.googleBusinessId)

      return { success: true, data: location }
    } catch (error) {
      log.error({ message: 'Error fetching GMB location details', error: String(error) })
      return { success: false, error: 'Failed to fetch Google My Business location details' }
    }
  }

  /**
   * Check if a business profile is connected to Google My Business.
   *
   * @param business  Optional pre-fetched business. If provided, skips the internal findById call.
   */
  async isConnectedToGMB(
    businessId: string,
    userId: string,
    business?: BusinessProfile
  ): Promise<ServiceResponse<boolean>> {
    try {
      const profile = business ?? (await this.findById(businessId, userId))?.data
      if (!profile) {
        return { success: false, error: 'Business profile not found', code: '404' }
      }

      const isConnected = !!profile.googleBusinessId
      return { success: true, data: isConnected }
    } catch (error) {
      return { success: false, error: 'Failed to check GMB connection status' }
    }
  }

  /**
   * Disconnect a business profile from Google My Business.
   *
   * @param business  Optional pre-fetched business. If provided, skips the internal findById call.
   */
  async disconnectFromGMB(
    businessId: string,
    userId: string,
    business?: BusinessProfile
  ): Promise<ServiceResponse<BusinessProfile>> {
    try {
      // Reuse the business if passed; otherwise update() will verify ownership.
      const updateResult = business
        ? await this.updateRaw(businessId, { googleBusinessId: undefined })
        : await this.update(businessId, userId, { googleBusinessId: undefined })

      return updateResult
    } catch (error) {
      return { success: false, error: 'Failed to disconnect from Google My Business' }
    }
  }
}

export const businessProfileService = new BusinessProfileService()
