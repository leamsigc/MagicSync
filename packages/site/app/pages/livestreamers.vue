<script setup lang="ts">
/**
 * Public livestreamer directory: `/livestreamers`.
 *
 * Full-height split view: a scrollable directory of streamers and recent
 * livestreams on the left, and a large live OpenStreetMap on the right.
 * Mobile switches between the list and the map with a segmented control.
 */
import LiveStreamMap from '~/components/live/LiveStreamMap.client.vue'
import {
  formatStreamDate,
  liveSinceLabel,
  platformLabel,
} from '~/utils/live-format'
import type { PublicStream } from '~/utils/live-public'

interface Streamer {
  handle: string
  accent: string
  message: string
  location: { lat: number, lng: number, label: string } | null
  live: boolean
  startedAt: string | null
  streamCount?: number
  lastStreamAt?: string | null
  fanPagePath: string
  travelPath: string
  platforms?: string[]
  coverImage?: string | null
}

interface StreamLink {
  href: string
  label: string
  kind: 'live' | 'recording' | 'watch'
}

definePageMeta({ layout: false })
useHead({ title: 'Livestreamers' })

const query = ref('')
const liveOnly = ref(false)
const platformFilter = ref('')
const mobileView = ref<'list' | 'map'>('list')
const mapRef = ref<{ fitAll: () => void, invalidateSize: () => void } | null>(null)

const {
  data,
  pending,
  error,
  refresh,
} = await useFetch<Streamer[]>('/api/v1/live/streamers', {
  key: 'livestreamers',
  default: () => [],
})

const { data: streamsData, refresh: refreshStreams } = await useFetch<PublicStream[]>('/api/v1/live/streams', {
  key: 'livestreamers-streams',
  default: () => [],
})

const recentStreams = computed(() => (streamsData.value ?? []).slice(0, 12))

function recentStreamLinks(stream: PublicStream): StreamLink[] {
  const links: StreamLink[] = []
  const seen = new Set<string>()
  const add = (href: string | null | undefined, label: string, kind: StreamLink['kind']) => {
    if (!href || seen.has(href)) return
    seen.add(href)
    links.push({ href, label, kind })
  }
  if (stream.live) {
    add(stream.watchUrl, `Watch live on ${platformLabel(stream.platform)}`, 'live')
    return links
  }
  add(stream.recordingUrl, 'Watch recording', 'recording')
  if (stream.watchUrl) add(stream.watchUrl, `Open on ${platformLabel(stream.platform)}`, 'watch')
  for (const destination of (stream.destinations ?? []).slice(0, 2)) {
    add(destination.recordingUrl, `Recording on ${platformLabel(destination.platform)}`, 'recording')
    add(destination.watchUrl, `${platformLabel(destination.platform)}`, 'watch')
  }
  return links.slice(0, 3)
}

const all = computed(() => data.value ?? [])
const liveCount = computed(() => all.value.filter(item => item.live).length)

const platformOptions = computed(() => {
  const platforms = new Set<string>()
  for (const streamer of all.value) {
    for (const platform of streamer.platforms ?? []) {
      if (platform) platforms.add(platform)
    }
  }
  return [...platforms].sort((a, b) => platformLabel(a).localeCompare(platformLabel(b)))
})

const streamers = computed(() => {
  const term = query.value.trim().toLowerCase()
  return all.value.filter((item) => {
    if (liveOnly.value && !item.live) return false
    if (platformFilter.value && !(item.platforms ?? []).includes(platformFilter.value)) return false
    if (!term) return true
    const platformText = (item.platforms ?? []).map(platform => platformLabel(platform)).join(' ').toLowerCase()
    return item.handle.toLowerCase().includes(term)
      || item.message.toLowerCase().includes(term)
      || (item.location?.label ?? '').toLowerCase().includes(term)
      || platformText.includes(term)
  })
})

const hasActiveFilters = computed(() => Boolean(query.value.trim() || liveOnly.value || platformFilter.value))

function clearFilters() {
  query.value = ''
  liveOnly.value = false
  platformFilter.value = ''
}

async function refreshAll() {
  await Promise.all([refresh(), refreshStreams()])
}

const mapMarkers = computed(() => streamers.value
  .filter(item => item.location)
  .map(item => ({
    id: item.handle,
    lat: item.location!.lat,
    lng: item.location!.lng,
    label: `@${item.handle}`,
    subtitle: item.message || item.location!.label,
    color: item.accent || undefined,
    live: item.live,
    image: item.coverImage || undefined,
    initial: item.handle.slice(0, 1).toUpperCase(),
    platforms: item.platforms ?? [],
    href: item.fanPagePath,
    links: [
      { label: 'Open fan page', href: item.fanPagePath },
      { label: 'Travel map', href: item.travelPath },
    ],
  })))

function locationLabel(location: Streamer['location']): string {
  if (!location) return ''
  return location.label || `${location.lat.toFixed(2)}, ${location.lng.toFixed(2)}`
}

function fitMap() {
  mapRef.value?.fitAll()
  nextTick(() => mapRef.value?.invalidateSize())
}

watch(mobileView, async (view) => {
  if (view !== 'map') return
  await nextTick()
  mapRef.value?.invalidateSize()
  mapRef.value?.fitAll()
})
</script>

<template>
  <div class="flex h-dvh flex-col overflow-hidden bg-default text-default">
    <!-- Slim custom top bar (page uses layout: false for a full-screen split view) -->
    <header class="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-default bg-elevated px-3 sm:h-16 sm:px-5">
      <div class="flex min-w-0 items-center gap-2">
        <NuxtLink
          to="/"
          class="flex min-h-11 items-center gap-2 rounded-xl px-1.5 py-1 transition hover:bg-muted/60"
          aria-label="MagicSync home"
        >
          <img src="/img/logo.png" alt="" class="size-7 object-contain sm:size-8">
          <span class="whitespace-nowrap text-sm font-bold tracking-tight text-highlighted sm:text-base">
            MagicSync <span class="text-primary">Live</span>
          </span>
        </NuxtLink>
        <span class="hidden text-muted sm:inline" aria-hidden="true">/</span>
        <span class="hidden text-sm font-medium text-muted sm:inline">Livestreamers</span>
      </div>
      <nav class="flex shrink-0 items-center gap-1 sm:gap-2" aria-label="MagicSync Live">
        <UButton
          to="/live-map"
          variant="ghost"
          color="neutral"
          size="sm"
          icon="i-lucide-globe"
          class="min-h-11"
        >
          <span class="hidden sm:inline">Live map</span>
          <span class="sm:hidden">Map</span>
        </UButton>
        <UButton
          to="/app/live"
          variant="outline"
          color="neutral"
          size="sm"
          icon="i-lucide-layout-dashboard"
          class="min-h-11"
        >
          <span class="hidden sm:inline">Dashboard</span>
          <span class="sm:hidden">Studio</span>
        </UButton>
      </nav>
    </header>

    <!-- Mobile list / map switch -->
    <div class="flex shrink-0 items-center gap-1.5 border-b border-default bg-default p-1.5 lg:hidden">
      <UButton
        class="min-h-11 flex-1 justify-center rounded-xl"
        :variant="mobileView === 'list' ? 'solid' : 'ghost'"
        :color="mobileView === 'list' ? 'primary' : 'neutral'"
        icon="i-lucide-users"
        :aria-pressed="mobileView === 'list'"
        @click="mobileView = 'list'"
      >
        Streamers
      </UButton>
      <UButton
        class="min-h-11 flex-1 justify-center rounded-xl"
        :variant="mobileView === 'map' ? 'solid' : 'ghost'"
        :color="mobileView === 'map' ? 'primary' : 'neutral'"
        icon="i-lucide-map"
        :aria-pressed="mobileView === 'map'"
        @click="mobileView = 'map'"
      >
        Map
      </UButton>
    </div>

    <div class="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(340px,36%)_minmax(0,1fr)]">
      <!-- LEFT: scrollable directory + recent streams -->
      <section
        class="min-h-0 min-w-0 flex-col overflow-hidden border-default lg:flex lg:border-r"
        :class="mobileView === 'list' ? 'flex' : 'hidden lg:flex'"
        aria-label="Streamers and recent livestreams"
      >
        <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-8 pt-5 sm:px-5">
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">MagicSync Live</p>
              <h1 class="mt-0.5 text-2xl font-bold tracking-tight text-highlighted sm:text-3xl">Livestreamers</h1>
            </div>
            <UButton
              variant="outline"
              color="neutral"
              size="sm"
              icon="i-lucide-refresh-cw"
              class="min-h-11 min-w-11 shrink-0 justify-center"
              :loading="pending"
              aria-label="Refresh streamers"
              @click="refreshAll"
            />
          </div>

          <p class="mt-2 text-sm leading-relaxed text-muted">
            Find a streamer, open their page to send a tip or an effect, or follow their travel map.
          </p>

          <div class="mt-4 flex flex-wrap items-center gap-2 text-xs">
            <span class="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-3 py-1.5 font-semibold text-red-700 dark:bg-red-950/50 dark:text-red-300">
              <span class="size-2 animate-pulse rounded-full bg-red-500" />
              {{ liveCount }} live now
            </span>
            <span class="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1.5 font-medium text-toned">
              <UIcon name="i-lucide-users" class="size-3.5" />
              {{ all.length }} streamer{{ all.length === 1 ? '' : 's' }}
            </span>
            <span class="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1.5 font-medium text-toned">
              <UIcon name="i-lucide-map-pin" class="size-3.5" />
              {{ mapMarkers.length }} on the map
            </span>
          </div>

          <div class="mt-4 space-y-3">
            <UInput
              v-model="query"
              type="search"
              placeholder="Search name, place or message"
              icon="i-lucide-search"
              size="lg"
              class="w-full"
              :ui="{ base: 'min-h-11 rounded-xl' }"
              aria-label="Search livestreamers"
            />

            <div class="flex flex-wrap items-center gap-2" role="group" aria-label="Filters">
              <UButton
                size="sm"
                class="min-h-11 rounded-full px-4"
                :variant="liveOnly ? 'solid' : 'outline'"
                :color="liveOnly ? 'error' : 'neutral'"
                icon="i-lucide-radio"
                :aria-pressed="liveOnly"
                @click="liveOnly = !liveOnly"
              >
                Live only
              </UButton>
              <template v-if="platformOptions.length">
                <UButton
                  size="sm"
                  class="min-h-11 rounded-full px-4"
                  :variant="platformFilter === '' ? 'soft' : 'outline'"
                  :color="platformFilter === '' ? 'primary' : 'neutral'"
                  :aria-pressed="platformFilter === ''"
                  @click="platformFilter = ''"
                >
                  All platforms
                </UButton>
                <UButton
                  v-for="platform in platformOptions"
                  :key="platform"
                  size="sm"
                  class="min-h-11 rounded-full px-4"
                  :variant="platformFilter === platform ? 'soft' : 'outline'"
                  :color="platformFilter === platform ? 'primary' : 'neutral'"
                  :aria-pressed="platformFilter === platform"
                  @click="platformFilter = platformFilter === platform ? '' : platform"
                >
                  {{ platformLabel(platform) }}
                </UButton>
              </template>
            </div>
          </div>

          <!-- Loading -->
          <div v-if="pending && !all.length" class="mt-6 space-y-3" aria-live="polite">
            <p class="flex items-center gap-2 text-sm text-muted">
              <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" /> Finding streamers…
            </p>
            <div class="grid grid-cols-2 gap-3">
              <div v-for="n in 4" :key="n" class="overflow-hidden rounded-2xl border border-default bg-elevated">
                <div class="aspect-video animate-pulse bg-muted" />
                <div class="space-y-2 p-3">
                  <div class="h-3.5 w-2/3 animate-pulse rounded bg-muted" />
                  <div class="h-3 w-1/2 animate-pulse rounded bg-muted" />
                </div>
              </div>
            </div>
          </div>

          <!-- Error -->
          <div v-else-if="error && !all.length" class="mt-6">
            <UAlert
              color="error"
              variant="soft"
              icon="i-lucide-wifi-off"
              title="We couldn't load the streamers"
              description="Check your connection and try again. Recent livestreams may still be available below."
            >
              <template #actions>
                <UButton size="sm" color="error" variant="solid" icon="i-lucide-refresh-cw" class="min-h-11" @click="refreshAll">
                  Try again
                </UButton>
              </template>
            </UAlert>
          </div>

          <template v-else>
            <ul v-if="streamers.length" class="mt-5 grid grid-cols-2 gap-3">
              <li v-for="streamer in streamers" :key="streamer.handle" class="min-w-0">
                <article
                  class="group relative flex h-full flex-col overflow-hidden rounded-2xl border bg-elevated transition duration-200 hover:-translate-y-0.5 hover:shadow-md"
                  :class="streamer.live ? 'border-red-300/70 dark:border-red-500/40' : 'border-default'"
                  data-testid="streamer-card"
                >
                  <div class="relative aspect-[16/10] w-full overflow-hidden bg-muted">
                    <img
                      v-if="streamer.coverImage"
                      :src="streamer.coverImage"
                      :alt="`@${streamer.handle} cover`"
                      class="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                      loading="lazy"
                    >
                    <div
                      v-else
                      class="flex h-full w-full items-center justify-center text-3xl font-extrabold uppercase text-white"
                      :style="{ background: `linear-gradient(135deg, ${streamer.accent || '#f59e0b'}, ${streamer.accent || '#f59e0b'}bb)` }"
                    >
                      {{ streamer.handle.slice(0, 1) }}
                    </div>

                    <div class="absolute left-2 top-2 flex flex-wrap gap-1">
                      <span
                        v-if="streamer.live"
                        class="inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white shadow-sm"
                      >
                        <span class="size-1.5 animate-pulse rounded-full bg-white" />
                        Live
                      </span>
                      <span
                        v-else
                        class="rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm"
                      >
                        Offline
                      </span>
                    </div>

                    <div
                      v-if="streamer.platforms?.length"
                      class="absolute inset-x-2 bottom-2 flex flex-wrap gap-1"
                    >
                      <span
                        v-for="platform in streamer.platforms.slice(0, 3)"
                        :key="platform"
                        class="rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm"
                      >
                        {{ platformLabel(platform) }}
                      </span>
                      <span
                        v-if="streamer.platforms.length > 3"
                        class="rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm"
                      >
                        +{{ streamer.platforms.length - 3 }}
                      </span>
                    </div>
                  </div>

                  <div class="flex flex-1 flex-col p-3">
                    <NuxtLink
                      :to="streamer.fanPagePath"
                      class="truncate text-sm font-bold text-highlighted after:absolute after:inset-0 after:z-0 hover:underline"
                    >
                      @{{ streamer.handle }}
                    </NuxtLink>
                    <p v-if="streamer.location" class="mt-1 flex items-center gap-1 text-xs text-muted">
                      <UIcon name="i-lucide-map-pin" class="size-3.5 shrink-0 text-primary" />
                      <span class="truncate">{{ locationLabel(streamer.location) }}</span>
                    </p>
                    <p v-if="streamer.message" class="mt-1.5 line-clamp-2 text-xs leading-relaxed text-muted">
                      {{ streamer.message }}
                    </p>
                    <div class="mt-auto flex items-center justify-between gap-1 pt-3">
                      <span
                        v-if="streamer.live && streamer.startedAt"
                        class="inline-flex items-center gap-1 text-[11px] font-medium text-red-600 dark:text-red-400"
                      >
                        <UIcon name="i-lucide-clock" class="size-3" />
                        Since {{ liveSinceLabel(streamer.startedAt) }}
                      </span>
                      <span v-else-if="streamer.streamCount" class="text-[11px] text-muted">
                        {{ streamer.streamCount }} stream{{ streamer.streamCount === 1 ? '' : 's' }}
                      </span>
                      <span v-else class="text-[11px] text-muted">View page</span>
                      <NuxtLink
                        :to="streamer.travelPath"
                        class="relative z-10 inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-muted transition hover:bg-muted/60 hover:text-highlighted"
                        :aria-label="`Travel map for @${streamer.handle}`"
                      >
                        <UIcon name="i-lucide-map" class="size-3.5" />
                        Map
                      </NuxtLink>
                    </div>
                  </div>
                </article>
              </li>
            </ul>

            <div v-else-if="!all.length" class="mt-6 rounded-2xl border border-dashed border-default bg-elevated/50 p-6 text-center">
              <UIcon name="i-lucide-tv-minimal" class="mx-auto size-7 text-muted" />
              <p class="mt-2 text-sm font-semibold text-highlighted">No livestreamers yet</p>
              <p class="mt-1 text-xs leading-relaxed text-muted">
                When a streamer publishes a fan page it appears here. Create yours in the MagicSync dashboard.
              </p>
              <UButton to="/app/live" variant="outline" color="neutral" size="sm" icon="i-lucide-layout-dashboard" class="mt-3 min-h-11">
                Open dashboard
              </UButton>
            </div>

            <div v-else class="mt-6 rounded-2xl border border-dashed border-default p-6 text-center">
              <UIcon name="i-lucide-search-x" class="mx-auto size-6 text-muted" />
              <p class="mt-2 text-sm font-semibold text-highlighted">No streamers match your search</p>
              <p class="mt-1 text-xs text-muted">Try a different name, place or filter.</p>
              <UButton
                v-if="hasActiveFilters"
                variant="outline"
                color="neutral"
                size="sm"
                class="mt-3 min-h-11"
                @click="clearFilters"
              >
                Clear filters
              </UButton>
            </div>
          </template>

          <!-- Recent livestreams (kept inside the scrollable left pane, visible on load) -->
          <section v-if="recentStreams.length" class="mt-8 border-t border-default pt-6" data-testid="recent-streams">
            <div class="flex items-start justify-between gap-2">
              <div>
                <h2 class="text-lg font-bold tracking-tight text-highlighted">Recent livestreams</h2>
                <p class="mt-0.5 text-xs leading-relaxed text-muted">
                  Watch a stream live now or open past recordings on the platform where they aired.
                </p>
              </div>
              <UButton
                to="/live-map"
                variant="ghost"
                color="neutral"
                size="xs"
                icon="i-lucide-globe"
                class="min-h-11 shrink-0"
              >
                Map
              </UButton>
            </div>

            <ul class="mt-3 space-y-3">
              <li
                v-for="stream in recentStreams"
                :key="stream.id"
                class="overflow-hidden rounded-2xl border bg-elevated transition hover:shadow-sm"
                :class="stream.live ? 'border-red-300/70 dark:border-red-500/40' : 'border-default'"
                data-testid="recent-stream"
              >
                <div class="flex gap-3 p-3">
                  <NuxtLink :to="stream.fanPagePath" class="relative block h-20 w-28 shrink-0 overflow-hidden rounded-xl bg-muted">
                    <img
                      v-if="stream.thumbnailUrl"
                      :src="stream.thumbnailUrl"
                      :alt="stream.title"
                      class="h-full w-full object-cover"
                      loading="lazy"
                      data-testid="recent-stream-thumbnail"
                    >
                    <span v-else class="flex h-full w-full items-center justify-center">
                      <UIcon name="i-lucide-video" class="size-6 text-muted" />
                    </span>
                  </NuxtLink>
                  <div class="min-w-0 flex-1">
                    <div class="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                      <UBadge :color="stream.live ? 'error' : 'neutral'" :variant="stream.live ? 'solid' : 'subtle'" size="sm">
                        {{ stream.live ? 'LIVE' : platformLabel(stream.platform) }}
                      </UBadge>
                      <span v-if="stream.startedAt">{{ formatStreamDate(stream.startedAt) }}</span>
                    </div>
                    <NuxtLink :to="stream.fanPagePath" class="mt-1 block">
                      <h3 class="line-clamp-2 text-sm font-semibold leading-snug text-highlighted hover:underline">{{ stream.title }}</h3>
                    </NuxtLink>
                    <p class="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted">
                      <span class="font-medium">@{{ stream.handle }}</span>
                      <span v-if="stream.location" class="inline-flex items-center gap-0.5">
                        · <UIcon name="i-lucide-map-pin" class="size-3" /> {{ locationLabel(stream.location) }}
                      </span>
                    </p>
                    <div class="mt-2 flex flex-wrap gap-1.5">
                      <a
                        v-for="link in recentStreamLinks(stream)"
                        :key="link.href"
                        :href="link.href"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="inline-flex min-h-11 items-center gap-1 rounded-lg px-3 py-2 text-[11px] font-semibold transition"
                        :class="link.kind === 'live'
                          ? 'bg-red-600 text-white hover:bg-red-700'
                          : 'border border-default bg-default text-highlighted hover:bg-muted/50'"
                        :data-testid="link.kind === 'recording' ? 'recent-stream-recording-link' : 'recent-stream-watch-link'"
                      >
                        <UIcon :name="link.kind === 'recording' ? 'i-lucide-history' : 'i-lucide-external-link'" class="size-3.5" />
                        {{ link.label }}
                      </a>
                    </div>
                  </div>
                </div>
              </li>
            </ul>
          </section>
        </div>
      </section>

      <!-- RIGHT: live map -->
      <section
        class="relative min-h-0 min-w-0 overflow-hidden"
        :class="mobileView === 'map' ? 'flex' : 'hidden lg:flex'"
        aria-label="Streamer map"
      >
        <ClientOnly>
          <LiveStreamMap
            ref="mapRef"
            class="h-full w-full"
            marker-style="avatar"
            bare
            :markers="mapMarkers"
            height="100%"
            empty-text="No streamers have shared a location yet. Add a location in your fan page settings to appear on the map."
          />
          <template #fallback>
            <div class="flex h-full w-full items-center justify-center bg-muted/30 text-sm text-muted">
              Loading map…
            </div>
          </template>
        </ClientOnly>

        <div class="pointer-events-none absolute inset-x-3 bottom-3 z-[900] flex items-end justify-between gap-2">
          <div class="pointer-events-auto rounded-full border border-default bg-default/90 px-3.5 py-2 text-xs font-medium text-toned shadow-sm backdrop-blur">
            <span class="inline-flex items-center gap-1.5">
              <UIcon name="i-lucide-map-pin" class="size-3.5 text-primary" />
              {{ mapMarkers.length }} on the map
            </span>
          </div>
          <UButton
            class="pointer-events-auto min-h-11 shadow-sm"
            variant="solid"
            color="neutral"
            size="md"
            icon="i-lucide-maximize-2"
            @click="fitMap"
          >
            Fit all
          </UButton>
        </div>
      </section>
    </div>
  </div>
</template>
