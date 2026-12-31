<script setup lang="ts">
/**
 * Public live map: `/live-map`.
 *
 * Every enabled fan page that set a stream location, plotted on a real
 * OpenStreetMap map with Leaflet. Live streams pulse red; offline streams are
 * gray. Clicking a pin opens the fan page. Data: `GET /api/v1/live/map`.
 */
import LiveStreamMap from '~/components/live/LiveStreamMap.client.vue'
import { formatStreamDate, platformLabel } from '~/utils/live-format'

interface MapPin {
  handle: string
  accent: string
  message: string
  location: { lat: number, lng: number, label: string }
  live: boolean
  startedAt: string | null
}

interface PublicStream {
  id: string
  handle: string
  title: string
  description: string | null
  live: boolean
  platform: string | null
  watchUrl: string | null
  recordingUrl: string | null
  thumbnailUrl: string | null
  location: { lat: number, lng: number, label: string } | null
  startedAt: string | null
  fanPagePath: string
}

useHead({ title: 'Live map' })

const liveOnly = ref(false)
const { data, pending, error, refresh } = await useFetch<MapPin[]>('/api/v1/live/map', {
  key: 'live-map',
  server: false,
})

const { data: streamsData } = await useFetch<PublicStream[]>('/api/v1/live/streams', {
  key: 'live-map-streams',
  server: false,
})

const allPins = computed(() => data.value ?? [])
const pins = computed(() => allPins.value.filter(pin => !liveOnly.value || pin.live))
const liveCount = computed(() => allPins.value.filter(pin => pin.live).length)
/** Ended broadcasts that saved a map location snapshot. */
const pastStreams = computed(() => (streamsData.value ?? []).filter(stream => !stream.live && stream.location))
const visiblePastStreams = computed(() => (liveOnly.value ? [] : pastStreams.value))
const markers = computed(() => [
  ...pins.value.map(pin => ({
    id: pin.handle,
    lat: Number(pin.location.lat),
    lng: Number(pin.location.lng),
    label: `@${pin.handle}`,
    subtitle: pin.message || pin.location.label,
    color: pin.accent || undefined,
    live: pin.live,
    href: `/f/${pin.handle}`,
  })),
  ...visiblePastStreams.value.map((stream) => {
    const location = stream.location!
    const links: Array<{ label: string, href: string }> = []
    if (stream.recordingUrl) {
      links.push({ label: `Watch recording (${platformLabel(stream.platform)})`, href: stream.recordingUrl })
    }
    if (stream.watchUrl && stream.watchUrl !== stream.recordingUrl) {
      links.push({ label: `Open on ${platformLabel(stream.platform)}`, href: stream.watchUrl })
    }
    return {
      id: `stream-${stream.id}`,
      lat: Number(location.lat),
      lng: Number(location.lng),
      label: stream.title,
      subtitle: [
        `@${stream.handle}`,
        formatStreamDate(stream.startedAt),
        location.label,
      ].filter(Boolean).join(' · '),
      live: false,
      kind: 'stream' as const,
      href: stream.fanPagePath,
      links,
    }
  }),
])

function startedLabel(value: string | null): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}
</script>

<template>
  <main class="mx-auto max-w-6xl px-4 py-10 sm:px-6">
    <div class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p class="text-xs font-semibold uppercase tracking-[0.18em] text-muted">MagicSync Live</p>
        <h1 class="mt-1 text-4xl font-bold tracking-tight text-highlighted">Live map</h1>
        <p class="mt-2 max-w-2xl text-sm text-muted">
          See where MagicSync streamers are broadcasting from on OpenStreetMap. Pins open their public fan page.
        </p>
      </div>
      <div class="flex flex-wrap gap-2">
        <UButton to="/livestreamers" variant="outline" color="neutral" icon="i-lucide-users">Explore all livestreamers</UButton>
      </div>
    </div>

    <div class="mt-6 grid gap-3 sm:grid-cols-4">
      <div class="rounded-2xl border border-default bg-elevated p-4">
        <p class="text-xs text-muted">Live now</p>
        <p class="mt-1 flex items-center gap-2 text-2xl font-bold text-highlighted">
          <span class="size-2.5 animate-pulse rounded-full bg-red-500" /> {{ liveCount }}
        </p>
      </div>
      <div class="rounded-2xl border border-default bg-elevated p-4">
        <p class="text-xs text-muted">Streamers with a location</p>
        <p class="mt-1 text-2xl font-bold text-highlighted">{{ allPins.length }}</p>
      </div>
      <div class="rounded-2xl border border-default bg-elevated p-4">
        <p class="text-xs text-muted">Past streams on the map</p>
        <p class="mt-1 text-2xl font-bold text-highlighted">{{ pastStreams.length }}</p>
      </div>
      <div class="flex flex-wrap items-center gap-3 rounded-2xl border border-default bg-elevated p-4">
        <label class="flex items-center gap-2 text-sm">
          <input v-model="liveOnly" type="checkbox" class="accent-red-600"> Live only
        </label>
        <UButton variant="outline" color="neutral" size="sm" icon="i-lucide-refresh-cw" @click="refresh()">Refresh</UButton>
      </div>
    </div>

    <div v-if="pending" class="mt-6 flex items-center gap-2 text-sm text-muted">
      <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" /> Loading live map…
    </div>
    <div v-else-if="error" class="mt-6 rounded-2xl border border-default bg-elevated p-6 text-sm text-muted">
      The live map is unavailable right now.
    </div>
    <template v-else>
      <div class="mt-6">
        <LiveStreamMap
          :markers="markers"
          height="480px"
          empty-text="No streams on the map yet. Set a location in your fan page settings to appear here."
        />
      </div>
      <p class="mt-2 text-xs text-muted">
        Red halo = live now · gray pin = streamer offline · blue pin = past stream location. Map data © OpenStreetMap contributors.
      </p>

      <ul v-if="pins.length" class="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <li
          v-for="pin in pins"
          :key="pin.handle"
          class="flex items-center gap-3 rounded-2xl border bg-elevated p-4"
          :class="pin.live ? 'border-red-300/70' : 'border-default'"
        >
          <span
            class="flex size-10 shrink-0 items-center justify-center rounded-xl text-base font-bold text-white"
            :style="{ background: pin.accent || '#f59e0b' }"
          >
            {{ pin.handle.slice(0, 1).toUpperCase() }}
          </span>
          <div class="min-w-0 flex-1">
            <NuxtLink :to="`/f/${pin.handle}`" class="block truncate font-semibold hover:underline" :style="{ color: pin.accent || undefined }">
              @{{ pin.handle }}
            </NuxtLink>
            <p class="truncate text-xs text-muted">
              {{ pin.location.label || `${pin.location.lat.toFixed(2)}, ${pin.location.lng.toFixed(2)}` }}
              <span v-if="pin.live && pin.startedAt"> · live since {{ startedLabel(pin.startedAt) }}</span>
            </p>
          </div>
          <UBadge :color="pin.live ? 'error' : 'neutral'" :variant="pin.live ? 'solid' : 'subtle'" size="sm">
            {{ pin.live ? 'LIVE' : 'Offline' }}
          </UBadge>
        </li>
      </ul>
      <div v-else class="mt-6 rounded-2xl border border-dashed border-default p-8 text-center text-sm text-muted">
        No streams on the map yet. Set a location in your fan page settings to appear here.
      </div>

      <section v-if="visiblePastStreams.length" class="mt-8" data-testid="past-streams">
        <h2 class="text-lg font-semibold text-highlighted">Past livestreams on the map</h2>
        <p class="mt-1 text-sm text-muted">Recordings and platform links from where each stream was broadcast.</p>
        <ul class="mt-4 grid gap-3 sm:grid-cols-2">
          <li
            v-for="stream in visiblePastStreams"
            :key="stream.id"
            class="flex gap-3 rounded-2xl border border-default bg-elevated p-4"
            data-testid="past-stream-card"
          >
            <img
              v-if="stream.thumbnailUrl"
              :src="stream.thumbnailUrl"
              :alt="stream.title"
              class="h-16 w-24 shrink-0 rounded-lg object-cover"
              loading="lazy"
            >
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2 text-xs text-muted">
                <UBadge color="neutral" variant="subtle" size="sm">{{ platformLabel(stream.platform) }}</UBadge>
                <span v-if="stream.startedAt">{{ formatStreamDate(stream.startedAt) }}</span>
              </div>
              <NuxtLink :to="stream.fanPagePath" class="mt-1 block truncate font-semibold text-highlighted hover:underline">
                {{ stream.title }}
              </NuxtLink>
              <p class="truncate text-xs text-muted">
                @{{ stream.handle }} · {{ stream.location?.label || `${stream.location?.lat.toFixed(2)}, ${stream.location?.lng.toFixed(2)}` }}
              </p>
              <div class="mt-2 flex flex-wrap gap-2">
                <a
                  v-if="stream.recordingUrl"
                  :href="stream.recordingUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex items-center gap-1 rounded-md border border-default px-2 py-1 text-xs font-semibold text-highlighted hover:bg-muted/40"
                  data-testid="past-stream-recording-link"
                >
                  <UIcon name="i-lucide-history" class="size-3.5" /> Watch recording
                </a>
                <a
                  v-if="stream.watchUrl && stream.watchUrl !== stream.recordingUrl"
                  :href="stream.watchUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex items-center gap-1 rounded-md border border-default px-2 py-1 text-xs font-semibold text-highlighted hover:bg-muted/40"
                  data-testid="past-stream-watch-link"
                >
                  <UIcon name="i-lucide-external-link" class="size-3.5" /> Open on {{ platformLabel(stream.platform) }}
                </a>
              </div>
            </div>
          </li>
        </ul>
      </section>
    </template>
  </main>
</template>
