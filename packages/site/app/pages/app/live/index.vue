<script setup lang="ts">
/**
 * Livestream dashboard hub: `/app/live`.
 *
 * Everything MagicSync Live in one place: the active business's fan page,
 * places and remote monitor, public fan/travel links, platform live limits,
 * an OpenStreetMap of streamers and the public streamer directory.
 */
import LiveStreamMap from '~/components/live/LiveStreamMap.client.vue'
import { useBusinessManager } from '#layers/BaseShared/app/composables/useBusinessManager'
import { formatStreamDateTime, platformLabel } from '~/utils/live-format'

useHead({ title: 'Livestream' })

interface SessionDestination {
  id: string
  platform: string
  accountName: string | null
  title: string | null
  description: string | null
  watchUrl: string | null
  recordingUrl: string | null
  thumbnailUrl: string | null
}

interface OwnerSession {
  id: string
  title: string
  description: string | null
  status: 'created' | 'live' | 'ended'
  startedAt: string | null
  endedAt: string | null
  locationLabel: string | null
  destinations: SessionDestination[]
}

interface Streamer {
  handle: string
  accent: string
  message: string
  location: { lat: number, lng: number, label: string } | null
  live: boolean
  startedAt: string | null
  fanPagePath: string
  travelPath: string
}

interface FanPage {
  id: string
  handle: string
  enabled: boolean
}

const { activeBusinessId } = useBusinessManager()
const localePath = useLocalePath()

const pageLink = (segment: string) => localePath(
  activeBusinessId.value
    ? `/app/business/${activeBusinessId.value}/live/${segment}`
    : '/app/business',
)

const {
  data: streamers,
  pending: streamersPending,
  refresh: refreshStreamers,
} = await useFetch<Streamer[]>('/api/v1/live/streamers', {
  key: 'app-live-streamers',
  server: false,
})

const { data: fanPages } = await useAsyncData(
  `app-live-fan-pages-${activeBusinessId.value ?? 'none'}`,
  () => activeBusinessId.value
    ? $fetch<FanPage[]>('/api/v1/live/fan', { query: { businessId: activeBusinessId.value } })
    : Promise.resolve([]),
  { server: false, watch: [activeBusinessId], default: () => [] },
)

const { data: mySessions } = await useAsyncData(
  `app-live-sessions-${activeBusinessId.value ?? 'none'}`,
  () => activeBusinessId.value
    ? $fetch<OwnerSession[]>('/api/v1/live/sessions', { query: { businessId: activeBusinessId.value } })
    : Promise.resolve([]),
  { server: false, watch: [activeBusinessId], default: () => [] },
)

const recentSessions = computed(() => (mySessions.value ?? [])
  .filter(session => session.status === 'live' || session.status === 'ended')
  .slice(0, 10))

interface SessionLink {
  href: string
  label: string
  kind: 'live' | 'recording' | 'watch'
}

function sessionLinks(session: OwnerSession): SessionLink[] {
  const links: SessionLink[] = []
  const seen = new Set<string>()
  const add = (href: string | null | undefined, label: string, kind: SessionLink['kind']) => {
    if (!href || seen.has(href)) return
    seen.add(href)
    links.push({ href, label, kind })
  }
  for (const destination of session.destinations ?? []) {
    if (destination.recordingUrl) {
      add(destination.recordingUrl, `Recording · ${platformLabel(destination.platform)}`, 'recording')
    }
    if (destination.watchUrl && destination.watchUrl !== destination.recordingUrl) {
      add(
        destination.watchUrl,
        `${session.status === 'live' ? 'Watch live' : 'Open'} · ${platformLabel(destination.platform)}`,
        session.status === 'live' ? 'live' : 'watch'
      )
    }
  }
  return links
}

const myPage = computed(() => (fanPages.value ?? [])[0] ?? null)
const allStreamers = computed(() => streamers.value ?? [])
const liveCount = computed(() => allStreamers.value.filter(item => item.live).length)
const mapMarkers = computed(() => allStreamers.value
  .filter(item => item.location)
  .map(item => ({
    id: item.handle,
    lat: item.location!.lat,
    lng: item.location!.lng,
    label: `@${item.handle}`,
    subtitle: item.message || item.location!.label,
    color: item.accent || undefined,
    live: item.live,
    href: item.fanPagePath,
  })))
const featured = computed(() => [...allStreamers.value]
  .sort((a, b) => Number(b.live) - Number(a.live))
  .slice(0, 6))

const platformLimits = [
  { name: 'Twitch', tag: '4K · H.264', tone: '4k' },
  { name: 'YouTube', tag: '4K · H.264', tone: '4k' },
  { name: 'Facebook', tag: '1080p · H.264', tone: '1080' },
  { name: 'Kick', tag: '1080p · H.264', tone: '1080' },
  { name: 'TikTok', tag: '1080p · H.264', tone: '1080' },
  { name: 'Instagram', tag: '1080p · H.264', tone: '1080' },
]

const cards = computed(() => [
  {
    title: 'Fan page & content',
    description: 'Markdown editor with images, dollar donations, location and moderation queue.',
    to: pageLink('fan'),
    cta: 'Open fan page',
    icon: 'i-lucide-star',
  },
  {
    title: 'Places',
    description: 'Add places, publish them and see them on your public OpenStreetMap travel map.',
    to: pageLink('places'),
    cta: 'Manage places',
    icon: 'i-lucide-map-pin',
  },
  {
    title: 'Remote monitor',
    description: 'Cloud remote control, live preview and streamer keys for your production devices.',
    to: pageLink('remote'),
    cta: 'Open remote',
    icon: 'i-lucide-monitor',
  },
])

function startedLabel(value: string | null): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}
</script>

<template>
  <div class="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 lg:px-8">
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <div class="flex items-center gap-2">
          <h1 class="text-2xl font-bold text-highlighted">Livestream</h1>
          <UBadge v-if="liveCount" color="error" variant="solid" size="sm" class="animate-pulse">
            ● {{ liveCount }} live
          </UBadge>
        </div>
        <p class="mt-1 max-w-2xl text-sm text-muted">
          Your live pages, stream settings, OpenStreetMap map and public streamer directory in one place.
        </p>
      </div>
      <div class="flex flex-wrap gap-2">
        <UButton to="/livestreamers" target="_blank" icon="i-lucide-radio" label="Explore streamers" />
        <UButton to="/live-map" target="_blank" variant="outline" color="neutral" icon="i-lucide-globe" label="Public live map" />
      </div>
    </div>

    <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <div class="rounded-2xl border border-default bg-elevated p-4">
        <div class="flex items-center gap-2 text-xs text-muted">
          <UIcon name="i-lucide-radio" class="size-3.5" /> Live right now
        </div>
        <p class="mt-1 text-2xl font-bold text-highlighted">{{ liveCount }}</p>
      </div>
      <div class="rounded-2xl border border-default bg-elevated p-4">
        <div class="flex items-center gap-2 text-xs text-muted">
          <UIcon name="i-lucide-users" class="size-3.5" /> Streamers
        </div>
        <p class="mt-1 text-2xl font-bold text-highlighted">{{ allStreamers.length }}</p>
      </div>
      <div class="rounded-2xl border border-default bg-elevated p-4">
        <div class="flex items-center gap-2 text-xs text-muted">
          <UIcon name="i-lucide-map-pin" class="size-3.5" /> On the map
        </div>
        <p class="mt-1 text-2xl font-bold text-highlighted">{{ mapMarkers.length }}</p>
      </div>
      <div class="rounded-2xl border border-default bg-elevated p-4">
        <div class="flex items-center gap-2 text-xs text-muted">
          <UIcon name="i-lucide-star" class="size-3.5" /> Your public page
        </div>
        <p class="mt-1 truncate text-lg font-bold text-highlighted">
          {{ myPage ? `@${myPage.handle}` : 'Not set up' }}
        </p>
      </div>
    </div>

    <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <div
        v-for="card in cards"
        :key="card.title"
        class="flex flex-col rounded-2xl border border-default bg-elevated p-5 transition hover:border-primary/40"
      >
        <div class="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <UIcon :name="card.icon" class="size-5" />
        </div>
        <h2 class="mt-3 text-base font-semibold text-highlighted">{{ card.title }}</h2>
        <p class="mt-1 flex-1 text-sm text-muted">{{ card.description }}</p>
        <div class="mt-4">
          <UButton :to="card.to" size="sm" variant="soft" trailing-icon="i-lucide-arrow-right">{{ card.cta }}</UButton>
        </div>
      </div>
      <div class="flex flex-col rounded-2xl border border-default bg-elevated p-5 transition hover:border-primary/40">
        <div class="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <UIcon name="i-lucide-external-link" class="size-5" />
        </div>
        <h2 class="mt-3 text-base font-semibold text-highlighted">Your public livestream pages</h2>
        <p class="mt-1 flex-1 text-sm text-muted">
          <template v-if="myPage">
            Share your fan page for dollars in tips and effects, and your OpenStreetMap travel map.
          </template>
          <template v-else>
            No fan page yet. Open your fan page settings to create it and get a public URL.
          </template>
        </p>
        <div class="mt-4 flex flex-wrap gap-2">
          <template v-if="myPage">
            <UButton :to="`/f/${myPage.handle}`" target="_blank" size="sm" variant="soft" icon="i-lucide-star">
              /f/{{ myPage.handle }}
            </UButton>
            <UButton :to="`/t/${myPage.handle}`" target="_blank" size="sm" variant="outline" color="neutral" icon="i-lucide-map">
              /t/{{ myPage.handle }}
            </UButton>
          </template>
          <UButton v-else :to="pageLink('fan')" size="sm" variant="soft" icon="i-lucide-plus">Create fan page</UButton>
        </div>
      </div>
    </div>

    <div class="rounded-2xl border border-default bg-elevated p-5" data-testid="my-recent-streams">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 class="font-semibold text-highlighted">Your recent livestreams</h2>
          <p class="text-xs text-muted">
            Saved platform links and recordings from streams you ran with MagicSync Live. Viewers can open them from your fan page and the live map.
          </p>
        </div>
        <UButton
          v-if="myPage"
          :to="`/f/${myPage.handle}`"
          target="_blank"
          size="xs"
          variant="outline"
          color="neutral"
          trailing-icon="i-lucide-arrow-up-right"
        >
          View public page
        </UButton>
      </div>
      <ul v-if="recentSessions.length" class="mt-4 grid gap-3 sm:grid-cols-2">
        <li
          v-for="session in recentSessions"
          :key="session.id"
          class="rounded-xl border border-default p-4"
          :class="session.status === 'live' ? 'border-red-300/70' : ''"
          data-testid="my-stream-card"
        >
          <div class="flex flex-wrap items-center gap-2 text-xs text-muted">
            <UBadge :color="session.status === 'live' ? 'error' : 'neutral'" :variant="session.status === 'live' ? 'solid' : 'subtle'" size="sm">
              {{ session.status === 'live' ? 'LIVE' : 'Ended' }}
            </UBadge>
            <span v-if="session.startedAt">{{ formatStreamDateTime(session.startedAt) }}</span>
            <span v-if="session.locationLabel">· {{ session.locationLabel }}</span>
          </div>
          <p class="mt-1 font-semibold text-highlighted">{{ session.title }}</p>
          <p v-if="session.description" class="mt-0.5 line-clamp-2 text-xs text-muted">{{ session.description }}</p>
          <div class="mt-3 flex flex-wrap gap-2">
            <a
              v-for="link in sessionLinks(session)"
              :key="link.href"
              :href="link.href"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition"
              :class="link.kind === 'live'
                ? 'bg-red-600 text-white hover:bg-red-700'
                : 'border border-default bg-default text-highlighted hover:bg-muted/40'"
              :data-testid="link.kind === 'recording' ? 'my-stream-recording-link' : 'my-stream-watch-link'"
            >
              <UIcon :name="link.kind === 'recording' ? 'i-lucide-history' : 'i-lucide-external-link'" class="size-3.5" />
              {{ link.label }}
            </a>
            <span v-if="!sessionLinks(session).length" class="text-xs text-muted">No platform link saved yet.</span>
          </div>
        </li>
      </ul>
      <p v-else class="mt-4 text-sm text-muted">
        No livestreams yet. Go live from the MagicSync app — Facebook and YouTube links and recordings are saved automatically when you stop streaming.
      </p>
    </div>

    <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div class="rounded-2xl border border-default bg-elevated p-5">
        <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="font-semibold text-highlighted">Streamer map</h2>
            <p class="text-xs text-muted">Live streams are red, offline streamers are gray. Powered by OpenStreetMap.</p>
          </div>
          <UButton to="/live-map" target="_blank" size="xs" variant="outline" color="neutral" trailing-icon="i-lucide-arrow-up-right">
            Open live map
          </UButton>
        </div>
        <LiveStreamMap
          :markers="mapMarkers"
          height="340px"
          empty-text="No streamers with a location yet."
        />
      </div>

      <div class="rounded-2xl border border-default bg-elevated p-5">
        <div class="flex items-center gap-2">
          <UIcon name="i-lucide-sliders-horizontal" class="size-4 text-muted" />
          <h2 class="font-semibold text-highlighted">Live platform limits</h2>
        </div>
        <p class="mt-1 text-xs text-muted">
          Every live stream uses H.264. If your quality preset is higher than the platform allows, we cap to its max and tell you.
        </p>
        <ul class="mt-4 space-y-2">
          <li
            v-for="platform in platformLimits"
            :key="platform.name"
            class="flex items-center justify-between gap-2 rounded-xl border border-default px-3 py-2 text-sm"
          >
            <span class="font-medium text-highlighted">{{ platform.name }}</span>
            <UBadge :color="platform.tone === '4k' ? 'success' : 'neutral'" variant="subtle" size="sm">
              up to {{ platform.tag }}
            </UBadge>
          </li>
        </ul>
        <p class="mt-3 text-xs text-muted">Custom RTMP servers use whatever quality you configure.</p>
      </div>
    </div>

    <div class="rounded-2xl border border-default bg-elevated p-5">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 class="font-semibold text-highlighted">Livestreamers</h2>
          <p class="text-xs text-muted">
            <span class="font-semibold text-red-600">● {{ liveCount }} live now</span>
            · {{ allStreamers.length }} streamer{{ allStreamers.length === 1 ? '' : 's' }} on MagicSync Live
          </p>
        </div>
        <div class="flex items-center gap-2">
          <UButton variant="outline" color="neutral" size="sm" icon="i-lucide-refresh-cw" :loading="streamersPending" @click="refreshStreamers()">
            Refresh
          </UButton>
          <UButton to="/livestreamers" target="_blank" size="sm" variant="ghost" trailing-icon="i-lucide-arrow-right">
            View all
          </UButton>
        </div>
      </div>

      <div v-if="streamersPending && !allStreamers.length" class="mt-4 flex items-center gap-2 text-sm text-muted">
        <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" /> Loading streamers…
      </div>
      <ul v-else-if="featured.length" class="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <li
          v-for="streamer in featured"
          :key="streamer.handle"
          class="flex flex-col rounded-xl border p-4"
          :class="streamer.live ? 'border-red-300/70' : 'border-default'"
        >
          <div class="flex items-start justify-between gap-2">
            <NuxtLink
              :to="streamer.fanPagePath"
              class="truncate font-semibold hover:underline"
              :style="{ color: streamer.accent || undefined }"
            >
              @{{ streamer.handle }}
            </NuxtLink>
            <UBadge :color="streamer.live ? 'error' : 'neutral'" :variant="streamer.live ? 'solid' : 'subtle'" size="sm">
              {{ streamer.live ? 'LIVE' : 'Offline' }}
            </UBadge>
          </div>
          <p v-if="streamer.message" class="mt-1 line-clamp-2 text-sm text-muted">{{ streamer.message }}</p>
          <p v-if="streamer.live && streamer.startedAt" class="mt-1 text-xs text-red-600">
            Live since {{ startedLabel(streamer.startedAt) }}
          </p>
          <div class="mt-3 flex flex-wrap gap-2">
            <UButton :to="streamer.fanPagePath" size="xs" variant="soft" color="primary" icon="i-lucide-star">Fan page</UButton>
            <UButton :to="streamer.travelPath" size="xs" variant="outline" color="neutral" icon="i-lucide-map">Travel</UButton>
          </div>
        </li>
      </ul>
      <p v-else class="mt-4 text-sm text-muted">
        No livestreamers yet. Publish your fan page to be the first one listed.
      </p>
    </div>
  </div>
</template>
