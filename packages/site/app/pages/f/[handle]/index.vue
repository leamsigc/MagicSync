<script setup lang="ts">
/**
 * Public fan profile: `/f/[handle]`.
 *
 * Centered streamer profile: avatar, live status, message, connected social
 * buttons, quick links to tip / effects / media, About markdown, the effects
 * showcase, livestreams & recordings and a travel-map preview.
 */
import LiveStreamMap from '~/components/live/LiveStreamMap.client.vue'
import {
  formatMoney,
  formatStreamDateTime,
  isDirectAudioUrl,
  isDirectVideoUrl,
  liveSinceLabel,
  platformLabel,
} from '~/utils/live-format'
import {
  buildStreamLinks,
  effectKindLabel,
  socialBrand,
  type FanPage,
  type PublicSocialLink,
  type PublicStream,
} from '~/utils/live-public'

interface LiveStatus {
  live?: boolean
  startedAt?: string | null
}

interface PublicPlace {
  id: string
  lat: number
  lng: number
  name: string
  date?: string | null
  text?: string | null
  picture?: string | null
}

const route = useRoute()
const handle = computed(() => String(route.params.handle ?? ''))

const {
  data: page,
  pending,
  error,
  refresh,
} = await useFetch<FanPage>(`/api/v1/live/fan/${handle.value}`, {
  key: `fan-${handle.value}`,
})

const { data: status } = await useFetch<LiveStatus>(`/api/v1/live/fan/${handle.value}/status`, {
  key: `fan-status-${handle.value}`,
  default: () => ({ live: false, startedAt: null }),
})

const { data: streamsData } = await useFetch<PublicStream[]>(`/api/v1/live/fan/${handle.value}/streams`, {
  key: `fan-streams-${handle.value}`,
  default: () => [],
})

const { data: socialsData } = await useFetch<PublicSocialLink[]>(`/api/v1/live/fan/${handle.value}/socials`, {
  key: `fan-socials-${handle.value}`,
  default: () => [],
})

const { data: placesData } = await useFetch<{ places?: PublicPlace[] }>(`/api/v1/live/places/public/${handle.value}`, {
  key: `fan-places-${handle.value}`,
  default: () => ({ places: [] }),
})

useHead({
  title: computed(() => page.value ? `@${page.value.handle} — MagicSync Live` : 'Fan page'),
})

const accent = computed(() => page.value?.settings.accent || '#f59e0b')
const currency = computed(() => page.value?.settings.currency || 'USD')
const streams = computed<PublicStream[]>(() => Array.isArray(streamsData.value) ? streamsData.value : [])
const effects = computed(() => page.value?.settings.effects ?? [])
const isLive = computed(() => Boolean(status.value?.live) || streams.value.some(stream => stream.live))
const liveStartedAt = computed(() => status.value?.startedAt ?? streams.value.find(stream => stream.live)?.startedAt ?? null)
const isNotFound = computed(() => {
  const err = error.value as { statusCode?: number, status?: number } | null
  return err?.statusCode === 404 || err?.status === 404
})

const socialItems = computed(() => {
  const list = Array.isArray(socialsData.value) ? socialsData.value : []
  return list
    .filter(social => social && social.url)
    .map(social => ({
      ...social,
      brand: socialBrand(social.platform),
      testId: `social-link-${String(social.platform ?? '').toLowerCase()}`,
    }))
})

const places = computed<PublicPlace[]>(() => {
  const list = placesData.value?.places
  return Array.isArray(list) ? list : []
})

const placeMarkers = computed(() => places.value
  .filter(place => Number.isFinite(Number(place.lat)) && Number.isFinite(Number(place.lng)))
  .map(place => ({
    id: place.id,
    lat: Number(place.lat),
    lng: Number(place.lng),
    label: place.name,
    subtitle: place.date || place.text || '',
    color: accent.value,
    live: false,
    image: place.picture || undefined,
    href: `/t/${page.value?.handle ?? handle.value}`,
  })))

const selectedEffectId = ref<string | null>(null)
function selectEffect(id: string) {
  selectedEffectId.value = id
}

const minTipLabel = computed(() => {
  const amounts = (page.value?.settings.tipAmounts ?? []).filter(amount => Number.isFinite(amount) && amount > 0)
  if (!amounts.length) return 'Choose an amount'
  return `From ${formatMoney(Math.min(...amounts), currency.value)}`
})

const effectsHint = computed(() => {
  if (!effects.value.length) return 'No effects yet'
  const prices = effects.value.map(effect => effect.priceCents).filter(price => Number.isFinite(price) && price > 0)
  const count = `${effects.value.length} effect${effects.value.length === 1 ? '' : 's'}`
  return prices.length ? `${count} · from ${formatMoney(Math.min(...prices), currency.value)}` : count
})

const mediaHint = computed(() => {
  const media = page.value?.settings.media
  if (!media) return ''
  return `${formatMoney(media.priceCents, currency.value)} · up to ${media.seconds}s`
})

function locationLabel(location: { lat: number, lng: number, label?: string } | null | undefined): string {
  if (!location) return ''
  return location.label || `${Number(location.lat).toFixed(2)}, ${Number(location.lng).toFixed(2)}`
}
</script>

<template>
  <main class="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 sm:py-10">
    <!-- Top navigation -->
    <div class="mb-5 flex items-center justify-between gap-2">
      <UButton to="/livestreamers" variant="ghost" color="neutral" icon="i-lucide-arrow-left" class="min-h-11">
        All streamers
      </UButton>
      <UButton to="/live-map" variant="ghost" color="neutral" icon="i-lucide-globe" class="min-h-11">
        Live map
      </UButton>
    </div>

    <!-- Loading -->
    <div v-if="pending && !page" class="space-y-4" aria-live="polite">
      <div class="rounded-3xl border border-default bg-elevated p-10 text-center">
        <div class="mx-auto size-24 animate-pulse rounded-full bg-muted" />
        <div class="mx-auto mt-4 h-7 w-48 animate-pulse rounded bg-muted" />
        <div class="mx-auto mt-3 h-4 w-64 animate-pulse rounded bg-muted" />
        <p class="mt-4 flex items-center justify-center gap-2 text-sm text-muted">
          <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" /> Loading fan page…
        </p>
      </div>
    </div>

    <!-- Error / not found -->
    <div v-else-if="error || !page" class="rounded-3xl border border-default bg-elevated p-8 text-center sm:p-12">
      <div class="mx-auto flex size-16 items-center justify-center rounded-2xl bg-muted">
        <UIcon :name="isNotFound ? 'i-lucide-user-x' : 'i-lucide-wifi-off'" class="size-8 text-muted" />
      </div>
      <h1 class="mt-4 text-xl font-bold text-highlighted">
        {{ isNotFound ? "We couldn't find this streamer" : 'This page is taking a break' }}
      </h1>
      <p class="mx-auto mt-1.5 max-w-sm text-sm leading-relaxed text-muted">
        <template v-if="isNotFound">
          The link may be wrong, or the page was moved. Browse other streamers to find someone to support.
        </template>
        <template v-else>
          We couldn't load this page right now. Check your connection and try again in a moment.
        </template>
      </p>
      <div class="mt-5 flex flex-wrap items-center justify-center gap-2">
        <UButton v-if="!isNotFound" variant="outline" color="neutral" icon="i-lucide-refresh-cw" class="min-h-11" @click="refresh()">
          Try again
        </UButton>
        <UButton to="/livestreamers" icon="i-lucide-users" class="min-h-11">
          Explore streamers
        </UButton>
      </div>
    </div>

    <div v-else class="space-y-5 sm:space-y-6">
      <!-- Hero -->
      <section
        class="overflow-hidden rounded-3xl border border-default bg-elevated shadow-sm"
        aria-labelledby="fan-hero-title"
      >
        <div
          class="px-6 py-8 text-center sm:px-10 sm:py-10"
          :style="{ background: `linear-gradient(180deg, ${accent}1f, transparent 72%)` }"
        >
          <div class="relative mx-auto flex size-24 items-center justify-center rounded-full text-4xl font-extrabold uppercase text-white shadow-lg ring-4 ring-elevated"
               :style="{ background: accent }">
            {{ page.handle.slice(0, 1) }}
            <span
              v-if="isLive"
              class="absolute -bottom-1 -right-1 flex size-8 items-center justify-center rounded-full border-4 border-elevated bg-red-600 text-white"
              aria-label="Live now"
            >
              <UIcon name="i-lucide-radio" class="size-4" />
            </span>
          </div>

          <div class="mt-4 flex flex-wrap items-center justify-center gap-2">
            <h1 id="fan-hero-title" class="text-3xl font-extrabold tracking-tight text-highlighted sm:text-4xl">
              @{{ page.handle }}
            </h1>
            <UBadge v-if="isLive" color="error" variant="solid" size="md" class="animate-pulse">
              ● LIVE
            </UBadge>
            <UBadge v-else color="neutral" variant="subtle" size="md">
              Offline
            </UBadge>
          </div>

          <p
            v-if="isLive && liveStartedAt"
            class="mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400"
          >
            <UIcon name="i-lucide-clock" class="size-3.5" /> Live since {{ liveSinceLabel(liveStartedAt) }}
          </p>

          <p
            v-if="page.settings.message"
            class="mx-auto mt-3 max-w-xl text-base leading-relaxed text-toned"
          >
            {{ page.settings.message }}
          </p>

          <div class="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-muted">
            <span v-if="page.settings.location" class="inline-flex items-center gap-1">
              <UIcon name="i-lucide-map-pin" class="size-3.5" /> {{ locationLabel(page.settings.location) }}
            </span>
            <span class="inline-flex items-center gap-1">
              <UIcon name="i-lucide-sparkles" class="size-3.5" /> MagicSync Live
            </span>
          </div>

          <div class="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            <UButton
              :to="`/f/${page.handle}/tip#tip`"
              size="lg"
              icon="i-lucide-hand-coins"
              class="min-h-12 rounded-xl px-5 text-base font-semibold"
              data-testid="cta-tip"
            >
              Send a tip
            </UButton>
            <UButton
              :to="`/f/${page.handle}/tip#effect`"
              variant="soft"
              color="primary"
              size="lg"
              icon="i-lucide-sparkles"
              class="min-h-12 rounded-xl px-5 text-base font-semibold"
              data-testid="cta-effect"
            >
              Send an effect
            </UButton>
            <UButton
              :to="`/f/${page.handle}/tip#media`"
              variant="outline"
              color="neutral"
              size="lg"
              icon="i-lucide-image"
              class="min-h-12 rounded-xl px-5 text-base font-semibold"
              data-testid="cta-media"
            >
              Share media
            </UButton>
            <UButton
              :to="`/t/${page.handle}`"
              variant="ghost"
              color="neutral"
              size="lg"
              icon="i-lucide-map"
              class="min-h-12 rounded-xl px-5 text-base font-semibold"
              data-testid="cta-travel"
            >
              Travel map
            </UButton>
          </div>
        </div>
      </section>

      <!-- Connected social channels -->
      <section
        v-if="socialItems.length"
        class="rounded-3xl border border-default bg-elevated p-5 sm:p-6"
        aria-labelledby="fan-socials-title"
      >
        <div class="flex items-center gap-2">
          <UIcon name="i-lucide-share-2" class="size-5 text-muted" />
          <h2 id="fan-socials-title" class="text-lg font-semibold text-highlighted">Watch / follow on</h2>
        </div>
        <p class="mt-1 text-sm text-muted">Open @{{ page.handle }}'s channels in a new tab.</p>
        <div class="mt-4 grid gap-2.5 sm:grid-cols-2">
          <a
            v-for="social in socialItems"
            :key="`${social.platform}-${social.url}`"
            :href="social.url"
            target="_blank"
            rel="noopener noreferrer"
            class="group flex min-h-14 items-center gap-3 rounded-2xl px-4 py-3 font-semibold shadow-sm transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-default"
            :style="{ background: social.brand.background, color: social.brand.foreground }"
            :data-testid="social.testId"
          >
            <span class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/20">
              <UIcon :name="social.brand.icon" class="size-5" />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-sm font-bold">{{ social.label || social.brand.label }}</span>
              <span class="block truncate text-xs opacity-85">{{ social.accountName }}</span>
            </span>
            <UIcon name="i-lucide-external-link" class="size-4 shrink-0 opacity-75 transition group-hover:opacity-100" />
          </a>
        </div>
      </section>

      <!-- Quick ways to support -->
      <section class="grid gap-3 sm:grid-cols-3" aria-label="Support this streamer">
        <NuxtLink
          :to="`/f/${page.handle}/tip#tip`"
          class="group flex flex-col rounded-2xl border border-default bg-elevated p-4 transition hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-md"
          data-testid="link-card-tip"
        >
          <span class="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <UIcon name="i-lucide-hand-coins" class="size-5" />
          </span>
          <span class="mt-3 text-base font-semibold text-highlighted">Send a tip</span>
          <span class="mt-1 flex-1 text-sm leading-relaxed text-muted">Choose an amount and add a nice note.</span>
          <span class="mt-3 flex items-center justify-between text-xs font-semibold text-primary">
            {{ minTipLabel }}
            <UIcon name="i-lucide-chevron-right" class="size-4 transition group-hover:translate-x-0.5" />
          </span>
        </NuxtLink>

        <NuxtLink
          :to="`/f/${page.handle}/tip#effect`"
          class="group flex flex-col rounded-2xl border border-default bg-elevated p-4 transition hover:-translate-y-0.5 hover:shadow-md"
          :style="{ borderColor: `${accent}55` }"
          data-testid="link-card-effect"
        >
          <span class="flex size-11 items-center justify-center rounded-xl" :style="{ background: `${accent}1f`, color: accent }">
            <UIcon name="i-lucide-sparkles" class="size-5" />
          </span>
          <span class="mt-3 text-base font-semibold text-highlighted">Send an effect</span>
          <span class="mt-1 flex-1 text-sm leading-relaxed text-muted">Play a sound or show a graphic live on stream.</span>
          <span class="mt-3 flex items-center justify-between text-xs font-semibold" :style="{ color: accent }">
            {{ effectsHint }}
            <UIcon name="i-lucide-chevron-right" class="size-4 transition group-hover:translate-x-0.5" />
          </span>
        </NuxtLink>

        <NuxtLink
          :to="`/f/${page.handle}/tip#media`"
          class="group flex flex-col rounded-2xl border border-default bg-elevated p-4 transition hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-md"
          data-testid="link-card-media"
        >
          <span class="flex size-11 items-center justify-center rounded-xl bg-muted text-highlighted">
            <UIcon name="i-lucide-image" class="size-5" />
          </span>
          <span class="mt-3 text-base font-semibold text-highlighted">Share media</span>
          <span class="mt-1 flex-1 text-sm leading-relaxed text-muted">Send a YouTube clip, image or shout-out to the stream.</span>
          <span class="mt-3 flex items-center justify-between text-xs font-semibold text-primary">
            {{ mediaHint }}
            <UIcon name="i-lucide-chevron-right" class="size-4 transition group-hover:translate-x-0.5" />
          </span>
        </NuxtLink>
      </section>

      <!-- About markdown -->
      <section v-if="page.settings.content" class="rounded-2xl border border-default bg-elevated p-6 sm:p-8">
        <div class="mb-3 flex items-center gap-2">
          <UIcon name="i-lucide-user-round" class="size-5 text-muted" />
          <h2 class="text-lg font-semibold text-highlighted">About @{{ page.handle }}</h2>
        </div>
        <div class="prose prose-sm max-w-none dark:prose-invert" data-testid="fan-page-content">
          <Markdown :value="page.settings.content" />
        </div>
      </section>

      <!-- Effects showcase -->
      <section
        v-if="effects.length"
        class="rounded-2xl border border-default bg-elevated p-6 sm:p-8"
        data-testid="fan-effects"
      >
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div class="flex items-center gap-2">
              <UIcon name="i-lucide-sparkles" class="size-5 text-muted" />
              <h2 class="text-lg font-semibold text-highlighted">Effects</h2>
            </div>
            <p class="mt-1 text-sm text-muted">
              Pick an effect to play live on stream. Choose and send it on the next page.
            </p>
          </div>
          <UButton
            :to="`/f/${page.handle}/tip#effect`"
            size="sm"
            variant="soft"
            color="primary"
            icon="i-lucide-wand-sparkles"
            class="min-h-11"
          >
            Send an effect
          </UButton>
        </div>

        <div class="mt-4 grid gap-4 sm:grid-cols-2">
          <article
            v-for="effect in effects"
            :key="effect.id"
            class="flex flex-col overflow-hidden rounded-2xl border transition"
            :class="selectedEffectId === effect.id ? 'border-primary ring-2 ring-primary/25' : 'border-default hover:shadow-sm'"
            data-testid="effect-card"
          >
            <div class="relative h-36 w-full overflow-hidden bg-muted">
              <img
                v-if="effect.imageUrl"
                :src="effect.imageUrl"
                :alt="effect.label"
                class="h-36 w-full object-cover"
                loading="lazy"
                data-testid="effect-preview-image"
              >
              <video
                v-if="effect.videoUrl && isDirectVideoUrl(effect.videoUrl)"
                :src="effect.videoUrl"
                :poster="effect.imageUrl || undefined"
                controls
                preload="none"
                class="h-36 w-full bg-black object-cover"
                data-testid="effect-preview-video"
              />
              <div
                v-if="!effect.imageUrl && !(effect.videoUrl && isDirectVideoUrl(effect.videoUrl))"
                class="flex h-full w-full items-center justify-center"
                :style="{ background: `linear-gradient(135deg, ${accent}22, transparent)` }"
              >
                <UIcon
                  :name="effect.kind === 'sound' ? 'i-lucide-volume-2' : 'i-lucide-sparkles'"
                  class="size-10 text-muted"
                />
              </div>
              <div class="absolute left-2 top-2">
                <UBadge
                  :color="effect.kind === 'sound' ? 'info' : 'primary'"
                  variant="solid"
                  size="sm"
                  :icon="effect.kind === 'sound' ? 'i-lucide-volume-2' : 'i-lucide-sparkles'"
                  data-testid="effect-kind"
                >
                  {{ effectKindLabel(effect.kind) }}
                </UBadge>
              </div>
            </div>

            <div class="flex flex-1 flex-col p-4">
              <button
                type="button"
                class="flex w-full items-start justify-between gap-2 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                :data-testid="`effect-select-${effect.id}`"
                :aria-pressed="selectedEffectId === effect.id"
                @click="selectEffect(effect.id)"
              >
                <span class="min-w-0">
                  <span class="block text-sm font-semibold text-highlighted">{{ effect.label }}</span>
                  <span v-if="effect.description" class="mt-0.5 block text-xs leading-relaxed text-muted">{{ effect.description }}</span>
                </span>
                <span class="shrink-0 text-sm font-bold tabular-nums text-highlighted">
                  {{ formatMoney(effect.priceCents, currency) }}
                </span>
              </button>

              <template v-if="effect.kind === 'sound' && effect.audioUrl">
                <audio
                  v-if="isDirectAudioUrl(effect.audioUrl)"
                  :src="effect.audioUrl"
                  controls
                  preload="none"
                  class="mt-3 w-full"
                  data-testid="effect-audio"
                />
                <a
                  v-else
                  :href="effect.audioUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-primary underline"
                  data-testid="effect-audio-link"
                >
                  <UIcon name="i-lucide-volume-2" class="size-3.5" /> Open sound
                </a>
              </template>

              <a
                v-if="effect.videoUrl && !isDirectVideoUrl(effect.videoUrl)"
                :href="effect.videoUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-primary underline"
                data-testid="effect-preview-video-link"
              >
                <UIcon name="i-lucide-play-circle" class="size-3.5" /> Watch preview
              </a>

              <div class="mt-auto pt-4">
                <UButton
                  :to="`/f/${page.handle}/tip#effect`"
                  block
                  size="md"
                  :variant="selectedEffectId === effect.id ? 'solid' : 'soft'"
                  color="primary"
                  icon="i-lucide-sparkles"
                  class="min-h-11"
                  :data-testid="`effect-send-link-${effect.id}`"
                  @click="selectedEffectId = effect.id"
                >
                  Send this effect
                </UButton>
              </div>
            </div>
          </article>
        </div>
      </section>

      <!-- Livestreams & recordings -->
      <section
        v-if="streams.length"
        class="rounded-2xl border border-default bg-elevated p-6 sm:p-8"
        data-testid="fan-streams"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <UIcon name="i-lucide-tv" class="size-5 text-muted" />
            <h2 class="text-lg font-semibold text-highlighted">Livestreams &amp; recordings</h2>
          </div>
          <span class="text-xs text-muted">Opens on the platform</span>
        </div>

        <div class="mt-4 grid gap-4 md:grid-cols-2">
          <article
            v-for="stream in streams"
            :key="stream.id"
            class="flex flex-col overflow-hidden rounded-2xl border bg-default"
            :class="stream.live ? 'border-red-300/70 dark:border-red-500/40' : 'border-default'"
            data-testid="stream-card"
          >
            <div class="relative">
              <img
                v-if="stream.thumbnailUrl"
                :src="stream.thumbnailUrl"
                :alt="stream.title"
                class="h-40 w-full object-cover"
                loading="lazy"
                data-testid="stream-thumbnail"
              >
              <div
                v-else
                class="flex h-32 items-center justify-center bg-muted/40"
                :style="{ background: `linear-gradient(135deg, ${accent}22, transparent)` }"
              >
                <UIcon name="i-lucide-video" class="size-8 text-muted" />
              </div>
              <span
                v-if="stream.live"
                class="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white"
              >
                <span class="size-1.5 animate-pulse rounded-full bg-white" /> LIVE
              </span>
            </div>
            <div class="flex flex-1 flex-col p-4">
              <div class="flex flex-wrap items-center gap-2 text-xs text-muted">
                <UBadge color="neutral" variant="subtle" size="sm">{{ platformLabel(stream.platform) }}</UBadge>
                <span v-if="stream.startedAt">{{ formatStreamDateTime(stream.startedAt) }}</span>
                <span v-if="stream.location" class="inline-flex items-center gap-1">
                  <UIcon name="i-lucide-map-pin" class="size-3.5" />
                  {{ locationLabel(stream.location) }}
                </span>
              </div>
              <h3 class="mt-2 text-base font-semibold leading-snug text-highlighted">{{ stream.title }}</h3>
              <p v-if="stream.description" class="mt-1 line-clamp-3 text-sm leading-relaxed text-muted">
                {{ stream.description }}
              </p>
              <div class="mt-auto flex flex-wrap gap-2 pt-4">
                <a
                  v-for="link in buildStreamLinks(stream)"
                  :key="link.href"
                  :href="link.href"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition"
                  :class="link.kind === 'live'
                    ? 'bg-red-600 text-white hover:bg-red-700'
                    : 'border border-default bg-elevated text-highlighted hover:bg-muted/50'"
                  :data-testid="link.kind === 'recording' ? 'stream-recording-link' : 'stream-watch-link'"
                >
                  <UIcon
                    :name="link.kind === 'live' ? 'i-lucide-radio' : link.kind === 'recording' ? 'i-lucide-history' : 'i-lucide-external-link'"
                    class="size-3.5"
                  />
                  {{ link.label }}
                </a>
              </div>
            </div>
          </article>
        </div>
      </section>

      <!-- Travel map preview -->
      <section
        v-if="places.length"
        class="rounded-2xl border border-default bg-elevated p-6 sm:p-8"
        data-testid="fan-travel-map"
      >
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div class="flex items-center gap-2">
              <UIcon name="i-lucide-map" class="size-5 text-muted" />
              <h2 class="text-lg font-semibold text-highlighted">Travel map</h2>
            </div>
            <p class="mt-1 text-sm text-muted">
              {{ places.length }} place{{ places.length === 1 ? '' : 's' }} shared by @{{ page.handle }}.
            </p>
          </div>
          <UButton
            :to="`/t/${page.handle}`"
            variant="outline"
            color="neutral"
            size="sm"
            icon="i-lucide-map"
            class="min-h-11"
          >
            Open travel map
          </UButton>
        </div>
        <div class="mt-4">
          <ClientOnly>
            <LiveStreamMap
              :markers="placeMarkers"
              height="260px"
              empty-text="No places on the map yet."
            />
            <template #fallback>
              <div class="flex h-[260px] items-center justify-center rounded-2xl border border-default bg-muted/30 text-sm text-muted">
                Loading map…
              </div>
            </template>
          </ClientOnly>
        </div>
      </section>

      <!-- Footer support note -->
      <p class="pb-4 text-center text-xs leading-relaxed text-muted">
        Tips, effects and media are sent in {{ currency }} to @{{ page.handle }}. You need a MagicSync account to send them.
      </p>
    </div>
  </main>
</template>
