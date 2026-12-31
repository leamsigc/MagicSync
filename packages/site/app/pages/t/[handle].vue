<script setup lang="ts">
/**
 * Public travel map: `/t/[handle]`.
 *
 * Published places for the handle plotted on OpenStreetMap (Leaflet), with
 * tag / planned / verified filters and a place detail card.
 */
import LiveStreamMap from '~/components/live/LiveStreamMap.client.vue'
import { formatStreamDate, platformLabel } from '~/utils/live-format'

interface StreamLocation {
  lat: number
  lng: number
  label: string
}

interface PublicStream {
  id: string
  title: string
  live: boolean
  platform: string | null
  watchUrl: string | null
  recordingUrl: string | null
  location: StreamLocation | null
  startedAt: string | null
  fanPagePath: string
}

interface Place {
  id: string
  lat: number
  lng: number
  name: string
  date?: string | null
  text?: string | null
  picture?: string | null
  verified?: boolean
  planned?: boolean
  tags?: string[]
  links?: unknown[]
}

const route = useRoute()
const handle = computed(() => String(route.params.handle ?? ''))

const tagFilter = ref('')
const plannedFilter = ref('')
const verifiedFilter = ref('')

const query = computed(() => ({
  tag: tagFilter.value || undefined,
  planned: plannedFilter.value || undefined,
  verified: verifiedFilter.value || undefined,
}))

const { data, pending, error, refresh } = await useFetch<{ places?: Place[] }>(`/api/v1/live/places/public/${handle.value}`, {
  key: `travel-${handle.value}`,
  server: false,
  query,
  watch: [tagFilter, plannedFilter, verifiedFilter],
})

const { data: streamsData } = await useFetch<PublicStream[]>(`/api/v1/live/fan/${handle.value}/streams`, {
  key: `travel-streams-${handle.value}`,
  server: false,
})

const streams = computed(() => (streamsData.value ?? []).filter(stream => stream.location))
const places = computed<Place[]>(() => data.value?.places ?? [])
const allTags = computed(() => [...new Set(places.value.flatMap(place => place.tags ?? []))])
const markers = computed(() => [
  ...places.value.map(place => ({
    id: place.id,
    lat: Number(place.lat),
    lng: Number(place.lng),
    label: place.name,
    subtitle: [place.planned ? 'Planned' : 'Visited', place.verified ? 'Verified' : '', place.date ?? ''].filter(Boolean).join(' · '),
    color: place.planned ? '#f59e0b' : '#2563eb',
    live: false,
    href: place.picture ?? undefined,
  })),
  ...streams.value.map((stream) => {
    const location = stream.location!
    const links: Array<{ label: string, href: string }> = []
    if (stream.recordingUrl) links.push({ label: `Recording (${platformLabel(stream.platform)})`, href: stream.recordingUrl })
    if (stream.watchUrl && stream.watchUrl !== stream.recordingUrl) {
      links.push({ label: stream.live ? `Watch live (${platformLabel(stream.platform)})` : `Open (${platformLabel(stream.platform)})`, href: stream.watchUrl })
    }
    return {
      id: `stream-${stream.id}`,
      lat: Number(location.lat),
      lng: Number(location.lng),
      label: `${stream.live ? '● LIVE · ' : ''}${stream.title}`,
      subtitle: ['Livestream', formatStreamDate(stream.startedAt), location.label].filter(Boolean).join(' · '),
      color: stream.live ? '#dc2626' : '#0d9488',
      live: stream.live,
      kind: 'stream' as const,
      href: stream.fanPagePath,
      links,
    }
  }),
])

const selected = ref<Place | null>(null)

function selectPlace(place: Place) {
  selected.value = place
}
</script>

<template>
  <main class="mx-auto max-w-6xl px-4 py-10 sm:px-6">
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <p class="text-xs font-semibold uppercase tracking-[0.18em] text-muted">Travel map</p>
        <h1 class="mt-1 text-3xl font-bold tracking-tight text-highlighted">
          @{{ handle }}
        </h1>
        <p class="mt-1 text-sm text-muted">Places visited and planned by this streamer, on OpenStreetMap.</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <UButton :to="`/f/${handle}`" variant="outline" color="neutral" size="sm" icon="i-lucide-star">Fan page</UButton>
        <UButton to="/livestreamers" variant="ghost" color="neutral" size="sm" icon="i-lucide-users">Explore streamers</UButton>
        <UButton to="/live-map" variant="ghost" color="neutral" size="sm" icon="i-lucide-globe">Live map</UButton>
      </div>
    </div>

    <div class="mt-5 flex flex-wrap items-center gap-2">
      <select v-model="tagFilter" class="h-9 rounded-lg border border-default bg-elevated px-3 text-sm text-highlighted" @change="refresh()">
        <option value="">All tags</option>
        <option v-for="tag in allTags" :key="tag" :value="tag">{{ tag }}</option>
      </select>
      <select v-model="plannedFilter" class="h-9 rounded-lg border border-default bg-elevated px-3 text-sm text-highlighted" @change="refresh()">
        <option value="">All places</option>
        <option value="true">Planned</option>
        <option value="false">Visited</option>
      </select>
      <select v-model="verifiedFilter" class="h-9 rounded-lg border border-default bg-elevated px-3 text-sm text-highlighted" @change="refresh()">
        <option value="">Any status</option>
        <option value="true">Verified</option>
        <option value="false">Unverified</option>
      </select>
      <span class="ml-auto text-xs text-muted">{{ places.length }} place{{ places.length === 1 ? '' : 's' }}</span>
    </div>

    <div v-if="pending" class="mt-6 flex items-center gap-2 text-sm text-muted">
      <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" /> Loading places…
    </div>
    <div v-else-if="error" class="mt-6 rounded-2xl border border-default bg-elevated p-6 text-sm text-muted">
      Travel map not found.
    </div>
    <template v-else>
      <div class="mt-5">
        <LiveStreamMap
          :markers="markers"
          height="420px"
          empty-text="No published places yet."
        />
        <p class="mt-2 text-xs text-muted">Amber = planned · blue = visited · teal = livestream location. Click a pin for details.</p>
      </div>

      <div v-if="selected" class="mt-6 rounded-2xl border border-default bg-elevated p-5">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h2 class="text-lg font-semibold text-highlighted">{{ selected.name }}</h2>
            <p class="mt-0.5 text-xs text-muted">
              {{ selected.planned ? 'Planned' : 'Visited' }}
              <span v-if="selected.verified"> · ✓ Verified</span>
              <span v-if="selected.date"> · {{ selected.date }}</span>
            </p>
          </div>
          <UButton size="xs" variant="ghost" color="neutral" icon="i-lucide-x" @click="selected = null">Close</UButton>
        </div>
        <p v-if="selected.text" class="mt-3 text-sm text-muted">{{ selected.text }}</p>
        <img
          v-if="selected.picture"
          :src="selected.picture"
          :alt="selected.name"
          class="mt-3 max-h-72 rounded-xl border border-default object-cover"
        >
        <ul v-if="Array.isArray(selected.links) && selected.links.length" class="mt-3 space-y-1 text-sm">
          <li v-for="(link, i) in selected.links" :key="i">
            <a v-if="typeof link === 'string'" :href="link" target="_blank" rel="noopener" class="text-primary underline">{{ link }}</a>
          </li>
        </ul>
      </div>

      <ul class="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <li
          v-for="place in places"
          :key="place.id"
          class="flex cursor-pointer flex-col overflow-hidden rounded-2xl border border-default bg-elevated transition hover:border-primary/50"
          @click="selectPlace(place)"
        >
          <img
            v-if="place.picture"
            :src="place.picture"
            :alt="place.name"
            class="h-32 w-full object-cover"
            loading="lazy"
          >
          <div class="flex flex-1 flex-col p-4">
            <div class="flex items-start justify-between gap-2">
              <h2 class="font-semibold text-highlighted">{{ place.name }}</h2>
              <UBadge :color="place.planned ? 'warning' : 'info'" variant="subtle" size="sm">
                {{ place.planned ? 'Planned' : 'Visited' }}
              </UBadge>
            </div>
            <p v-if="place.text" class="mt-1 line-clamp-2 text-sm text-muted">{{ place.text }}</p>
            <p class="mt-auto pt-3 text-xs text-muted">
              {{ Number(place.lat).toFixed(3) }}, {{ Number(place.lng).toFixed(3) }}
              <span v-if="place.date"> · {{ place.date }}</span>
              <span v-if="place.verified"> · ✓</span>
            </p>
            <p v-if="place.tags?.length" class="mt-1 text-xs text-muted">#{{ place.tags.join(' #') }}</p>
          </div>
        </li>
      </ul>
      <div v-if="!places.length" class="mt-6 rounded-2xl border border-dashed border-default p-8 text-center text-sm text-muted">
        No published places match these filters yet.
      </div>

      <section v-if="streams.length" class="mt-8" data-testid="travel-streams">
        <h2 class="text-lg font-semibold text-highlighted">Livestreams from this streamer</h2>
        <p class="mt-1 text-sm text-muted">Live and past broadcasts with the location they were streamed from.</p>
        <ul class="mt-4 grid gap-3 sm:grid-cols-2">
          <li
            v-for="stream in streams"
            :key="stream.id"
            class="rounded-2xl border border-default bg-elevated p-4"
            data-testid="travel-stream-card"
          >
            <div class="flex flex-wrap items-center gap-2 text-xs text-muted">
              <UBadge :color="stream.live ? 'error' : 'neutral'" :variant="stream.live ? 'solid' : 'subtle'" size="sm">
                {{ stream.live ? 'LIVE' : platformLabel(stream.platform) }}
              </UBadge>
              <span v-if="stream.startedAt">{{ formatStreamDate(stream.startedAt) }}</span>
              <span v-if="stream.location">· {{ stream.location.label || `${stream.location.lat.toFixed(2)}, ${stream.location.lng.toFixed(2)}` }}</span>
            </div>
            <NuxtLink :to="stream.fanPagePath" class="mt-1 block font-semibold text-highlighted hover:underline">
              {{ stream.title }}
            </NuxtLink>
            <div class="mt-2 flex flex-wrap gap-2">
              <a
                v-if="stream.recordingUrl"
                :href="stream.recordingUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1 rounded-md border border-default px-2 py-1 text-xs font-semibold text-highlighted hover:bg-muted/40"
              >
                <UIcon name="i-lucide-history" class="size-3.5" /> Watch recording
              </a>
              <a
                v-if="stream.watchUrl && stream.watchUrl !== stream.recordingUrl"
                :href="stream.watchUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1 rounded-md border border-default px-2 py-1 text-xs font-semibold text-highlighted hover:bg-muted/40"
              >
                <UIcon name="i-lucide-external-link" class="size-3.5" />
                {{ stream.live ? 'Watch live' : `Open on ${platformLabel(stream.platform)}` }}
              </a>
            </div>
          </li>
        </ul>
      </section>
    </template>
  </main>
</template>
