<script setup lang="ts">
/**
 * Public send page: `/f/[handle]/tip`.
 *
 * Three friendly tabs synced with the URL hash:
 * - `#tip`    send a dollar tip
 * - `#effect` send an effect (buy/use effect packs, pay per effect)
 * - `#media`  share a YouTube video, an image or a message on stream
 *
 * Orders require a signed-in viewer; payment capture runs through Stripe and
 * a 503 is surfaced honestly (never a fake success).
 */
import {
  formatMoney,
  isDirectAudioUrl,
  isDirectVideoUrl,
  isHttpUrl,
  youtubeThumbnailUrl,
  youtubeVideoId,
} from '~/utils/live-format'
import {
  describeApiError,
  effectKindLabel,
  type FanEffect,
  type FanEffectPack,
  type FanPage,
} from '~/utils/live-public'

type TipTab = 'tip' | 'effect' | 'media'
type MediaType = 'youtube' | 'image' | 'message'
type NoticeTone = 'success' | 'error'

const route = useRoute()
const router = useRouter()
const handle = computed(() => String(route.params.handle ?? ''))

const {
  data: page,
  pending,
  error,
  refresh,
} = await useFetch<FanPage>(`/api/v1/live/fan/${handle.value}`, {
  key: `fan-tip-${handle.value}`,
})

useHead({
  title: computed(() => page.value ? `Send to @${page.value.handle} — MagicSync Live` : 'Send something'),
})

const accent = computed(() => page.value?.settings.accent || '#f59e0b')
const currency = computed(() => page.value?.settings.currency || 'USD')
const isNotFound = computed(() => {
  const err = error.value as { statusCode?: number, status?: number } | null
  return err?.statusCode === 404 || err?.status === 404
})

/* ------------------------------- session ------------------------------- */
// Resolved client-side from the credits endpoint (200 = signed-in viewer,
// 401/403 = anonymous). Keeps SSR and first client render identical and avoids
// importing the browser auth client into the server bundle.
const signedIn = ref(false)
const sessionPending = ref(true)
const showSignInNotice = computed(() => !signedIn.value && !sessionPending.value)
const loginUrl = computed(() => `/login?redirect=${encodeURIComponent(route.fullPath)}`)

/* ------------------------------ hash tabs ------------------------------ */
const tabs: Array<{ id: TipTab, label: string, hint: string, icon: string }> = [
  { id: 'tip', label: 'Send a tip', hint: 'Dollars straight to the streamer', icon: 'i-lucide-hand-coins' },
  { id: 'effect', label: 'Send an effect', hint: 'Play a sound or overlay live', icon: 'i-lucide-sparkles' },
  { id: 'media', label: 'Share media', hint: 'YouTube, image or message', icon: 'i-lucide-image' },
]

function tabFromHash(hash: string): TipTab {
  const clean = hash.replace(/^#/, '').toLowerCase()
  return clean === 'effect' || clean === 'media' ? clean : 'tip'
}

// Always start on the tip tab so SSR and the first client render match; the
// hash from the URL (e.g. #media) is applied right after mount.
const activeTab = ref<TipTab>('tip')

function setTab(tab: TipTab) {
  if (tab !== activeTab.value) notice.value = null
  activeTab.value = tab
  if (route.hash !== `#${tab}`) {
    router.replace({ path: route.path, query: route.query, hash: `#${tab}` }).catch(() => {})
  }
}

watch(() => route.hash, (hash) => {
  const next = tabFromHash(hash)
  if (next !== activeTab.value) notice.value = null
  activeTab.value = next
})
onMounted(() => {
  activeTab.value = tabFromHash(route.hash)
  void loadCredits()
})

/* ------------------------------- notices ------------------------------- */
const notice = ref<{ tone: NoticeTone, text: string } | null>(null)

function setNotice(tone: NoticeTone, text: string) {
  notice.value = { tone, text }
}

async function postOrder(body: Record<string, unknown>): Promise<{ id?: string }> {
  return await $fetch<{ id?: string }>(`/api/v1/live/fan/${handle.value}/orders`, {
    method: 'POST',
    body,
  })
}

async function captureOrder(orderId: string): Promise<void> {
  await $fetch(`/api/v1/live/fan/${handle.value}/orders/${orderId}/capture`, {
    method: 'POST',
  })
}

/* -------------------------------- credits ------------------------------ */
const creditBalance = ref(0)
const creditsLoaded = ref(false)
const creditsLoading = ref(false)
let creditsRequestId = 0

async function loadCredits() {
  const requestId = ++creditsRequestId
  creditsLoading.value = true
  try {
    const res = await $fetch<{ effect?: number }>(`/api/v1/live/fan/${handle.value}/credits`)
    if (requestId !== creditsRequestId) return
    const balance = Number(res?.effect ?? 0)
    creditBalance.value = Number.isFinite(balance) ? Math.max(0, Math.trunc(balance)) : 0
    creditsLoaded.value = true
    signedIn.value = true
  }
  catch (err: unknown) {
    if (requestId !== creditsRequestId) return
    const status = Number((err as { statusCode?: number, status?: number })?.statusCode
      ?? (err as { status?: number })?.status ?? 0)
    if (status === 401 || status === 403) {
      signedIn.value = false
      creditBalance.value = 0
      creditsLoaded.value = false
    }
  }
  finally {
    if (requestId === creditsRequestId) {
      creditsLoading.value = false
      sessionPending.value = false
    }
  }
}

/* --------------------------------- tip --------------------------------- */
const tipAmounts = computed(() => (page.value?.settings.tipAmounts ?? [])
  .filter(amount => Number.isFinite(amount) && amount > 0))
const selectedAmount = ref<number | null>(null)
const tipMessage = ref('')
const tipBusy = ref(false)

async function sendTip() {
  if (!selectedAmount.value) {
    setNotice('error', 'Choose an amount first.')
    return
  }
  if (!signedIn.value) {
    setNotice('error', 'Please sign in to send a tip.')
    return
  }
  tipBusy.value = true
  notice.value = null
  try {
    const order = await postOrder({
      kind: 'tip',
      amountCents: selectedAmount.value,
      message: tipMessage.value.trim() || undefined,
    })
    if (!order?.id) throw new Error('Your order was created, but no order id came back. Please try again.')
    await captureOrder(order.id)
    setNotice('success', 'Thank you! Your tip was sent.')
    tipMessage.value = ''
  }
  catch (err) {
    setNotice('error', describeApiError(err, 'We could not send your tip. Please try again.'))
  }
  finally {
    tipBusy.value = false
  }
}

/* ------------------------------- effects ------------------------------- */
const effects = computed<FanEffect[]>(() => page.value?.settings.effects ?? [])
const defaultPacks: FanEffectPack[] = [
  { id: 'pack-5', label: '5 sends', quantity: 5, priceCents: 500 },
  { id: 'pack-10', label: '10 sends', quantity: 10, priceCents: 500 },
]
const packs = computed<FanEffectPack[]>(() => {
  const list = page.value?.settings.effectPacks
  return Array.isArray(list) ? list : defaultPacks
})

const selectedEffectId = ref<string | null>(null)
const selectedEffect = computed(() => effects.value.find(effect => effect.id === selectedEffectId.value) ?? null)
const effectBusy = ref(false)
const creditBusy = ref(false)
const packBusyId = ref<string | null>(null)

function selectEffect(id: string) {
  selectedEffectId.value = id
  notice.value = null
}

async function sendEffectPaid() {
  const effect = selectedEffect.value
  if (!effect) {
    setNotice('error', 'Pick an effect first.')
    return
  }
  if (!signedIn.value) {
    setNotice('error', 'Please sign in to send an effect.')
    return
  }
  effectBusy.value = true
  notice.value = null
  try {
    const order = await postOrder({ kind: 'effect', effectId: effect.id })
    if (!order?.id) throw new Error('Your order was created, but no order id came back. Please try again.')
    await captureOrder(order.id)
    setNotice('success', `"${effect.label}" was sent! It will play on stream.`)
    await loadCredits()
  }
  catch (err) {
    setNotice('error', describeApiError(err, 'We could not send that effect. Please try again.'))
  }
  finally {
    effectBusy.value = false
  }
}

async function sendEffectWithCredit() {
  const effect = selectedEffect.value
  if (!effect) {
    setNotice('error', 'Pick an effect first.')
    return
  }
  if (!signedIn.value) {
    setNotice('error', 'Please sign in to use your effect sends.')
    return
  }
  if (creditBalance.value < 1) {
    setNotice('error', 'You do not have any effect sends yet. Buy a pack below.')
    return
  }
  creditBusy.value = true
  notice.value = null
  try {
    await postOrder({ kind: 'effect', effectId: effect.id, useCredit: true })
    await loadCredits()
    setNotice('success', `"${effect.label}" was sent using 1 send! You have ${creditBalance.value} left.`)
  }
  catch (err) {
    setNotice('error', describeApiError(err, 'We could not use a send for that effect. Please try again.'))
  }
  finally {
    creditBusy.value = false
  }
}

async function buyPack(pack: FanEffectPack) {
  if (!signedIn.value) {
    setNotice('error', 'Please sign in to buy an effect pack.')
    return
  }
  packBusyId.value = pack.id
  notice.value = null
  try {
    const order = await postOrder({ kind: 'effect', packId: pack.id })
    if (!order?.id) throw new Error('Your order was created, but no order id came back. Please try again.')
    await captureOrder(order.id)
    await loadCredits()
    setNotice('success', `Pack added! You now have ${creditBalance.value} effect send${creditBalance.value === 1 ? '' : 's'} ready.`)
  }
  catch (err) {
    setNotice('error', describeApiError(err, 'We could not buy that pack. Please try again.'))
  }
  finally {
    packBusyId.value = null
  }
}

/* -------------------------------- media -------------------------------- */
const mediaTypes: Array<{ id: MediaType, label: string, hint: string, icon: string }> = [
  { id: 'youtube', label: 'YouTube video', hint: 'Paste a YouTube link', icon: 'i-lucide-play-circle' },
  { id: 'image', label: 'Image', hint: 'Upload a picture or paste a link', icon: 'i-lucide-image' },
  { id: 'message', label: 'Just a message', hint: 'Write a shout-out, no file needed', icon: 'i-lucide-message-square' },
]
const mediaType = ref<MediaType>('youtube')
const youtubeUrl = ref('')
const imageUrlInput = ref('')
const uploadedImageUrl = ref('')
const uploadedImageName = ref('')
const imageUploading = ref(false)
const imageUploadError = ref('')
const imageFileInput = ref<HTMLInputElement | null>(null)
const mediaMessage = ref('')
const mediaBusy = ref(false)

const youtubeId = computed(() => youtubeVideoId(youtubeUrl.value))
const youtubePreview = computed(() => youtubeId.value ? youtubeThumbnailUrl(youtubeId.value) : '')
const youtubeInvalid = computed(() => youtubeUrl.value.trim().length > 0 && !youtubeId.value)

const pastedImageUrl = computed(() => {
  const value = imageUrlInput.value.trim()
  if (!value) return ''
  return isHttpUrl(value) || value.startsWith('/') ? value : ''
})
const imageUrlInvalid = computed(() => Boolean(imageUrlInput.value.trim()) && !pastedImageUrl.value)
const imageMediaUrl = computed(() => pastedImageUrl.value || uploadedImageUrl.value)
const imagePreview = computed(() => imageMediaUrl.value)
const imagePreviewCaption = computed(() => {
  if (pastedImageUrl.value) return 'Image link preview'
  if (uploadedImageUrl.value) return uploadedImageName.value || 'Uploaded image'
  return ''
})

const mediaPrice = computed(() => page.value?.settings.media?.priceCents ?? 0)
const mediaSeconds = computed(() => page.value?.settings.media?.seconds ?? 0)
const mediaModerated = computed(() => Boolean(page.value?.settings.media?.moderated))

function clearImage() {
  uploadedImageUrl.value = ''
  uploadedImageName.value = ''
  imageUrlInput.value = ''
  imageUploadError.value = ''
  if (imageFileInput.value) imageFileInput.value.value = ''
}

async function onImageFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  imageUploadError.value = ''
  if (!file) return
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
    imageUploadError.value = 'Please choose a JPG, PNG, WebP or GIF image.'
    return
  }
  imageUploading.value = true
  notice.value = null
  try {
    const form = new FormData()
    form.append('file', file)
    const uploaded = await $fetch<{ url?: string, name?: string }>(`/api/v1/live/fan/${handle.value}/media/upload`, {
      method: 'POST',
      body: form,
    })
    if (!uploaded?.url) throw new Error('The upload did not return a file link. Please try again.')
    uploadedImageUrl.value = uploaded.url
    uploadedImageName.value = uploaded.name || file.name
  }
  catch (err) {
    imageUploadError.value = !signedIn.value
      ? 'Sign in first, then upload your image.'
      : describeApiError(err, 'We could not upload that image. Please try again.')
  }
  finally {
    imageUploading.value = false
  }
}

const mediaValid = computed(() => {
  if (mediaType.value === 'youtube') return Boolean(youtubeId.value)
  if (mediaType.value === 'image') return Boolean(imageMediaUrl.value) && !imageUploading.value
  return mediaMessage.value.trim().length > 0
})
const mediaMissingHint = computed(() => {
  if (mediaValid.value) return ''
  if (mediaType.value === 'youtube') return 'Paste a valid YouTube link to continue.'
  if (mediaType.value === 'image') return imageUploading.value ? 'Wait for the image to finish uploading.' : 'Upload an image or paste an image link to continue.'
  return 'Write your message to continue.'
})
const canSendMedia = computed(() => mediaValid.value && signedIn.value && !mediaBusy.value && !imageUploading.value)

async function sendMedia() {
  if (!signedIn.value) {
    setNotice('error', 'Please sign in to share media.')
    return
  }
  if (!mediaValid.value) {
    setNotice('error', mediaMissingHint.value || 'Finish the steps above first.')
    return
  }
  mediaBusy.value = true
  notice.value = null
  try {
    let body: Record<string, unknown>
    if (mediaType.value === 'youtube') {
      const id = youtubeId.value
      if (!id) throw new Error('Paste a valid YouTube video link first.')
      body = {
        kind: 'media',
        mediaType: 'youtube',
        mediaUrl: youtubeUrl.value.trim(),
        thumbnailUrl: youtubeThumbnailUrl(id),
        message: mediaMessage.value.trim() || undefined,
      }
    }
    else if (mediaType.value === 'image') {
      const url = imageMediaUrl.value
      if (!url) throw new Error('Upload an image or paste an image link first.')
      body = {
        kind: 'media',
        mediaType: 'image',
        mediaUrl: url,
        message: mediaMessage.value.trim() || undefined,
      }
    }
    else {
      const message = mediaMessage.value.trim()
      if (!message) throw new Error('Write your message first.')
      body = { kind: 'media', mediaType: 'message', message }
    }

    const order = await postOrder(body)
    if (!order?.id) throw new Error('Your order was created, but no order id came back. Please try again.')
    await captureOrder(order.id)
    const moderatedNote = mediaModerated.value ? ' The streamer will approve it before it appears.' : ''
    setNotice('success', `Thanks! Your media was sent to @${page.value?.handle ?? handle.value}.${moderatedNote}`)
    youtubeUrl.value = ''
    imageUrlInput.value = ''
    uploadedImageUrl.value = ''
    uploadedImageName.value = ''
    imageUploadError.value = ''
    mediaMessage.value = ''
  }
  catch (err) {
    setNotice('error', describeApiError(err, 'We could not send your media. Please try again.'))
  }
  finally {
    mediaBusy.value = false
  }
}
</script>

<template>
  <main class="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 sm:py-10">
    <UButton
      :to="`/f/${handle}`"
      variant="ghost"
      color="neutral"
      icon="i-lucide-arrow-left"
      class="mb-4 min-h-11"
    >
      Back to @{{ page?.handle || handle }}
    </UButton>

    <!-- Loading -->
    <div v-if="pending && !page" class="rounded-3xl border border-default bg-elevated p-10 text-center" aria-live="polite">
      <UIcon name="i-lucide-loader-circle" class="mx-auto size-8 animate-spin text-muted" />
      <p class="mt-3 text-sm text-muted">Loading @{{ handle }}'s page…</p>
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
          The link may be wrong, or the page was moved. Find the streamer again in the directory.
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

    <div v-else class="space-y-5">
      <!-- Header -->
      <header
        class="rounded-3xl border border-default bg-elevated p-5 shadow-sm sm:p-6"
        :style="{ background: `linear-gradient(135deg, ${accent}14, transparent 70%)` }"
      >
        <div class="flex flex-wrap items-center gap-3">
          <div
            class="flex size-14 shrink-0 items-center justify-center rounded-full text-xl font-extrabold uppercase text-white shadow"
            :style="{ background: accent }"
          >
            {{ page.handle.slice(0, 1) }}
          </div>
          <div class="min-w-0 flex-1">
            <p class="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">MagicSync Live</p>
            <p class="truncate text-lg font-extrabold tracking-tight text-highlighted">@{{ page.handle }}</p>
            <p v-if="page.settings.message" class="truncate text-sm text-muted">{{ page.settings.message }}</p>
          </div>
        </div>
        <h1 class="mt-5 text-2xl font-extrabold tracking-tight text-highlighted sm:text-3xl">
          Choose what you want to send
        </h1>
        <p class="mt-1 text-sm leading-relaxed text-muted">
          Send a tip, play an effect on the livestream, or share something for the stream. Pick one below.
        </p>
      </header>

      <!-- Signed-out notice -->
      <UAlert
        v-if="showSignInNotice"
        color="warning"
        variant="soft"
        icon="i-lucide-log-in"
        title="Sign in to send a tip, effect or media"
        description="It only takes a second. You will come right back to this page."
        data-testid="signin-notice"
      >
        <template #actions>
          <UButton
            :to="loginUrl"
            icon="i-lucide-log-in"
            class="min-h-11"
            data-testid="signin-button"
          >
            Sign in to continue
          </UButton>
        </template>
      </UAlert>

      <!-- Tabs synced with #tip / #effect / #media -->
      <div class="grid gap-2 sm:grid-cols-3" role="tablist" aria-label="What do you want to send?">
        <UButton
          v-for="tab in tabs"
          :key="tab.id"
          block
          size="lg"
          class="min-h-16 justify-start rounded-2xl px-4 py-3 text-left"
          :variant="activeTab === tab.id ? 'soft' : 'outline'"
          :color="activeTab === tab.id ? 'primary' : 'neutral'"
          role="tab"
          :aria-selected="activeTab === tab.id"
          :tabindex="activeTab === tab.id ? 0 : -1"
          :data-testid="`tab-${tab.id}`"
          @click="setTab(tab.id)"
        >
          <span class="flex w-full items-center gap-3">
            <span
              class="flex size-10 shrink-0 items-center justify-center rounded-xl"
              :class="activeTab === tab.id ? 'bg-primary text-inverted' : 'bg-muted text-toned'"
            >
              <UIcon :name="tab.icon" class="size-5" />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-sm font-bold sm:text-base">{{ tab.label }}</span>
              <span class="block truncate text-xs font-normal text-muted">{{ tab.hint }}</span>
            </span>
            <UIcon
              v-if="activeTab === tab.id"
              name="i-lucide-circle-check"
              class="size-5 shrink-0 text-primary"
            />
          </span>
        </UButton>
      </div>

      <!-- Result / error notice -->
      <UAlert
        v-if="notice"
        :color="notice.tone === 'success' ? 'success' : 'error'"
        variant="soft"
        :icon="notice.tone === 'success' ? 'i-lucide-circle-check' : 'i-lucide-triangle-alert'"
        :title="notice.text"
        data-testid="tip-notice"
      />

      <!-- ======================= TIP TAB ======================= -->
      <section
        v-if="activeTab === 'tip'"
        class="rounded-2xl border border-default bg-elevated p-5 sm:p-6"
        role="tabpanel"
        data-testid="tab-panel-tip"
      >
        <div class="flex items-start gap-3">
          <span class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <UIcon name="i-lucide-hand-coins" class="size-5" />
          </span>
          <div>
            <h2 class="text-xl font-bold tracking-tight text-highlighted">Send a tip</h2>
            <p class="mt-1 text-sm text-muted">Every dollar goes straight to @{{ page.handle }}.</p>
          </div>
        </div>

        <div class="mt-5">
          <p class="text-sm font-semibold text-highlighted">Choose an amount</p>
          <div v-if="tipAmounts.length" class="mt-3 flex flex-wrap gap-2.5" role="group" aria-label="Tip amount">
            <UButton
              v-for="amount in tipAmounts"
              :key="amount"
              size="lg"
              class="min-h-14 min-w-[92px] rounded-2xl px-6 text-lg font-bold tabular-nums"
              :variant="selectedAmount === amount ? 'solid' : 'outline'"
              :color="selectedAmount === amount ? 'primary' : 'neutral'"
              :icon="selectedAmount === amount ? 'i-lucide-check' : undefined"
              :aria-pressed="selectedAmount === amount"
              data-testid="tip-amount"
              @click="selectedAmount = amount"
            >
              {{ formatMoney(amount, currency) }}
            </UButton>
          </div>
          <p v-else class="mt-3 rounded-xl border border-dashed border-default p-4 text-sm text-muted">
            This streamer hasn't set tip amounts yet. Send them an effect or media instead.
          </p>
        </div>

        <div class="mt-5">
          <UFormField label="Add a message (optional)" name="tipMessage" hint="Up to 500 characters">
            <UTextarea
              v-model="tipMessage"
              class="w-full"
              :rows="3"
              maxlength="500"
              placeholder="Say something nice…"
              data-testid="tip-message"
            />
          </UFormField>
        </div>

        <div class="mt-5 flex flex-wrap items-center gap-3">
          <UButton
            size="lg"
            icon="i-lucide-send"
            class="min-h-12 rounded-xl px-6 text-base font-semibold"
            :loading="tipBusy"
            :disabled="!selectedAmount || !signedIn || tipBusy"
            data-testid="tip-send"
            @click="sendTip"
          >
            Send tip{{ selectedAmount ? ` · ${formatMoney(selectedAmount, currency)}` : '' }}
          </UButton>
          <p class="text-xs text-muted">
            {{ signedIn ? 'Secure payment. You will see a confirmation right here.' : 'Sign in above to send a tip.' }}
          </p>
        </div>
      </section>

      <!-- ====================== EFFECT TAB ====================== -->
      <div v-else-if="activeTab === 'effect'" class="space-y-5" role="tabpanel" data-testid="tab-panel-effect">
        <section class="rounded-2xl border border-default bg-elevated p-5 sm:p-6">
          <div class="flex items-start gap-3">
            <span class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <UIcon name="i-lucide-sparkles" class="size-5" />
            </span>
            <div>
              <h2 class="text-xl font-bold tracking-tight text-highlighted">Send an effect</h2>
              <p class="mt-1 text-sm leading-relaxed text-muted">
                Pick an effect to play live on stream. Sound effects play a sound; overlay effects show a graphic.
              </p>
            </div>
          </div>

          <!-- Credit balance -->
          <div
            v-if="signedIn && creditsLoaded"
            class="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-default bg-default px-4 py-3"
            data-testid="effect-credit-balance"
          >
            <p class="flex items-center gap-2 text-sm font-semibold text-highlighted">
              <UIcon name="i-lucide-ticket" class="size-4 text-primary" />
              You have {{ creditBalance }} effect send{{ creditBalance === 1 ? '' : 's' }} ready
            </p>
            <span v-if="creditsLoading" class="text-xs text-muted">Updating…</span>
          </div>

          <div v-if="!effects.length" class="mt-5 rounded-2xl border border-dashed border-default p-6 text-center">
            <UIcon name="i-lucide-sparkles" class="mx-auto size-7 text-muted" />
            <p class="mt-2 text-sm font-semibold text-highlighted">No effects yet</p>
            <p class="mt-1 text-sm text-muted">This streamer hasn't added any effects yet. Check back soon or send a tip instead.</p>
          </div>

          <div v-else class="mt-5 grid gap-4 sm:grid-cols-2">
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
                  class="flex w-full items-start justify-between gap-2 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  :data-testid="`effect-select-${effect.id}`"
                  :aria-pressed="selectedEffectId === effect.id"
                  @click="selectEffect(effect.id)"
                >
                  <span class="min-w-0">
                    <span class="block text-sm font-semibold text-highlighted">{{ effect.label }}</span>
                    <span v-if="effect.description" class="mt-0.5 block text-xs leading-relaxed text-muted">{{ effect.description }}</span>
                  </span>
                  <span class="shrink-0 text-right">
                    <span class="block text-sm font-bold tabular-nums text-highlighted">
                      {{ formatMoney(effect.priceCents, currency) }}
                    </span>
                    <span
                      class="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold"
                      :class="selectedEffectId === effect.id ? 'text-primary' : 'text-muted'"
                    >
                      <UIcon
                        :name="selectedEffectId === effect.id ? 'i-lucide-check-circle-2' : 'i-lucide-circle'"
                        class="size-3.5"
                      />
                      {{ selectedEffectId === effect.id ? 'Selected' : 'Choose' }}
                    </span>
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
              </div>
            </article>
          </div>

          <!-- Send action bar -->
          <div v-if="effects.length" class="mt-5 rounded-2xl border border-default bg-default p-4 sm:p-5">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div class="min-w-0">
                <p class="text-sm font-semibold text-highlighted">
                  {{ selectedEffect ? `Selected: ${selectedEffect.label}` : 'Pick an effect above' }}
                </p>
                <p class="mt-0.5 text-xs text-muted">
                  {{ selectedEffect ? `Play it live on @${page.handle}'s stream.` : 'Tap an effect card to choose it, then send it below.' }}
                </p>
              </div>
              <span v-if="selectedEffect" class="text-lg font-bold tabular-nums text-highlighted">
                {{ formatMoney(selectedEffect.priceCents, currency) }}
              </span>
            </div>

            <div class="mt-4 flex flex-wrap gap-2.5">
              <UButton
                v-if="creditBalance > 0"
                size="lg"
                variant="soft"
                color="success"
                icon="i-lucide-ticket"
                class="min-h-12 rounded-xl px-5 text-base font-semibold"
                :loading="creditBusy"
                :disabled="!selectedEffect || creditBusy || effectBusy || !signedIn"
                data-testid="effect-use-credit"
                @click="sendEffectWithCredit"
              >
                Use 1 send · free
              </UButton>
              <UButton
                size="lg"
                icon="i-lucide-send"
                class="min-h-12 rounded-xl px-5 text-base font-semibold"
                :loading="effectBusy"
                :disabled="!selectedEffect || effectBusy || creditBusy || !signedIn"
                data-testid="effect-send"
                @click="sendEffectPaid"
              >
                Send effect{{ selectedEffect ? ` · ${formatMoney(selectedEffect.priceCents, currency)}` : '' }}
              </UButton>
            </div>
            <p v-if="!signedIn" class="mt-2 text-xs text-muted">Sign in above to send an effect.</p>
          </div>
        </section>

        <!-- Effect packs -->
        <section v-if="packs.length" class="rounded-2xl border border-default bg-elevated p-5 sm:p-6">
          <div class="flex items-start gap-3">
            <span class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted text-toned">
              <UIcon name="i-lucide-package" class="size-5" />
            </span>
            <div>
              <h2 class="text-xl font-bold tracking-tight text-highlighted">Buy effect sends</h2>
              <p class="mt-1 text-sm leading-relaxed text-muted">
                Buy a bundle of effect sends and use them whenever you want.
              </p>
            </div>
          </div>

          <div class="mt-4 grid gap-3 sm:grid-cols-2">
            <div
              v-for="pack in packs"
              :key="pack.id"
              class="flex flex-col rounded-2xl border border-default bg-default p-4"
              data-testid="effect-pack-card"
            >
              <p class="text-lg font-bold text-highlighted">
                {{ pack.quantity }} send{{ pack.quantity === 1 ? '' : 's' }} — {{ formatMoney(pack.priceCents, currency) }}
              </p>
              <p
                v-if="pack.label && pack.label.trim() && pack.label.trim().toLowerCase() !== `${pack.quantity} sends` && pack.label.trim().toLowerCase() !== `${pack.quantity} send`"
                class="mt-0.5 text-xs font-medium text-muted"
              >
                {{ pack.label }}
              </p>
              <p class="mt-1 flex-1 text-xs leading-relaxed text-muted">
                Each send plays one effect. Use them one at a time, whenever you like.
              </p>
              <UButton
                block
                size="md"
                icon="i-lucide-shopping-bag"
                class="mt-3 min-h-11 rounded-xl"
                :loading="packBusyId === pack.id"
                :disabled="!signedIn || (packBusyId !== null && packBusyId !== pack.id)"
                :data-testid="`pack-buy-${pack.id}`"
                @click="buyPack(pack)"
              >
                Buy pack
              </UButton>
            </div>
          </div>
          <p v-if="!signedIn" class="mt-3 text-xs text-muted">Sign in above to buy an effect pack.</p>
        </section>
      </div>

      <!-- ======================= MEDIA TAB ======================= -->
      <section
        v-else
        class="rounded-2xl border border-default bg-elevated p-5 sm:p-6"
        role="tabpanel"
        data-testid="tab-panel-media"
      >
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="flex items-start gap-3">
            <span class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <UIcon name="i-lucide-image" class="size-5" />
            </span>
            <div>
              <h2 class="text-xl font-bold tracking-tight text-highlighted">Share media on stream</h2>
              <p class="mt-1 text-sm leading-relaxed text-muted">
                Send a YouTube video, a picture or a message to @{{ page.handle }}'s stream.
              </p>
            </div>
          </div>
          <UBadge color="neutral" variant="subtle" size="md" class="shrink-0">
            {{ formatMoney(mediaPrice, currency) }} · up to {{ mediaSeconds }}s
          </UBadge>
        </div>

        <p v-if="mediaModerated" class="mt-4 flex items-start gap-2 rounded-xl border border-default bg-default px-3.5 py-2.5 text-xs leading-relaxed text-muted">
          <UIcon name="i-lucide-shield-check" class="mt-0.5 size-4 shrink-0 text-primary" />
          The streamer approves media before it appears on stream.
        </p>

        <!-- Step 1 -->
        <div class="mt-6">
          <p class="flex items-center gap-2 text-sm font-semibold text-highlighted">
            <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">1</span>
            Choose what to share
          </p>
          <div class="mt-3 grid gap-2.5 sm:grid-cols-3">
            <button
              v-for="type in mediaTypes"
              :key="type.id"
              type="button"
              class="flex min-h-20 w-full items-start gap-3 rounded-2xl border p-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              :class="mediaType === type.id
                ? 'border-primary bg-primary/5 ring-2 ring-primary/20'
                : 'border-default bg-default hover:border-primary/40 hover:bg-muted/40'"
              :aria-pressed="mediaType === type.id"
              :data-testid="`media-type-${type.id}`"
              @click="mediaType = type.id"
            >
              <span
                class="flex size-10 shrink-0 items-center justify-center rounded-xl"
                :class="mediaType === type.id ? 'bg-primary text-inverted' : 'bg-muted text-toned'"
              >
                <UIcon :name="type.icon" class="size-5" />
              </span>
              <span class="min-w-0 flex-1">
                <span class="block text-sm font-bold text-highlighted">{{ type.label }}</span>
                <span class="mt-0.5 block text-xs leading-snug text-muted">{{ type.hint }}</span>
              </span>
              <UIcon
                v-if="mediaType === type.id"
                name="i-lucide-circle-check"
                class="mt-0.5 size-4 shrink-0 text-primary"
              />
            </button>
          </div>

          <!-- YouTube -->
          <div v-if="mediaType === 'youtube'" class="mt-4 space-y-3">
            <UFormField
              label="YouTube link"
              name="youtubeUrl"
              hint="Paste a youtube.com/watch?v=…, youtu.be/… or youtube.com/shorts/… link."
            >
              <UInput
                v-model="youtubeUrl"
                type="url"
                inputmode="url"
                placeholder="https://youtu.be/..."
                class="w-full"
                :ui="{ base: 'min-h-12 rounded-xl' }"
                data-testid="media-youtube-url"
              />
            </UFormField>
            <p v-if="youtubeInvalid" class="flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
              <UIcon name="i-lucide-triangle-alert" class="size-3.5" />
              That does not look like a YouTube link yet.
            </p>
            <p v-else-if="youtubeId" class="flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <UIcon name="i-lucide-circle-check" class="size-3.5" />
              YouTube video found.
            </p>
            <div v-if="youtubePreview" class="overflow-hidden rounded-2xl border border-default bg-black">
              <img
                :src="youtubePreview"
                alt="YouTube video preview"
                class="aspect-video w-full object-cover"
                data-testid="media-youtube-preview"
              >
            </div>
          </div>

          <!-- Image -->
          <div v-else-if="mediaType === 'image'" class="mt-4 space-y-4">
            <input
              ref="imageFileInput"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              class="hidden"
              data-testid="media-image-input"
              @change="onImageFileChange"
            >
            <div class="rounded-2xl border border-dashed border-default bg-default p-4 sm:p-5">
              <div class="flex flex-col items-center gap-4 sm:flex-row">
                <div v-if="imagePreview" class="relative h-24 w-36 shrink-0 overflow-hidden rounded-xl border border-default bg-muted">
                  <img
                    :src="imagePreview"
                    :alt="imagePreviewCaption || 'Image preview'"
                    class="h-full w-full object-cover"
                    data-testid="media-image-preview"
                  >
                </div>
                <div v-else class="flex size-20 shrink-0 items-center justify-center rounded-xl bg-muted">
                  <UIcon name="i-lucide-image" class="size-8 text-muted" />
                </div>
                <div class="min-w-0 flex-1 text-center sm:text-left">
                  <p class="truncate text-sm font-semibold text-highlighted">
                    {{ imagePreview ? imagePreviewCaption : 'Upload an image' }}
                  </p>
                  <p class="mt-0.5 text-xs leading-relaxed text-muted">
                    JPG, PNG, WebP or GIF. We upload it for you.
                  </p>
                  <div class="mt-3 flex flex-wrap justify-center gap-2 sm:justify-start">
                    <UButton
                      size="md"
                      icon="i-lucide-upload"
                      class="min-h-11 rounded-xl"
                      :loading="imageUploading"
                      :disabled="imageUploading"
                      @click="imageFileInput?.click()"
                    >
                      {{ imagePreview ? 'Choose another' : 'Choose image' }}
                    </UButton>
                    <UButton
                      v-if="imagePreview"
                      size="md"
                      variant="ghost"
                      color="neutral"
                      icon="i-lucide-x"
                      class="min-h-11"
                      @click="clearImage"
                    >
                      Remove
                    </UButton>
                  </div>
                </div>
              </div>
              <p v-if="imageUploading" class="mt-3 flex items-center gap-2 text-xs text-muted" aria-live="polite">
                <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" /> Uploading image…
              </p>
              <UAlert
                v-if="imageUploadError"
                class="mt-3"
                color="error"
                variant="soft"
                icon="i-lucide-triangle-alert"
                :title="imageUploadError"
                data-testid="media-upload-error"
              />
            </div>

            <UFormField
              label="Or paste an image link"
              name="imageUrl"
              hint="Optional. Use this instead of uploading a file."
            >
              <UInput
                v-model="imageUrlInput"
                type="url"
                inputmode="url"
                placeholder="https://example.com/photo.jpg"
                class="w-full"
                :ui="{ base: 'min-h-12 rounded-xl' }"
                data-testid="media-image-url"
              />
            </UFormField>
            <p v-if="imageUrlInvalid" class="flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
              <UIcon name="i-lucide-triangle-alert" class="size-3.5" />
              That does not look like a valid image link yet.
            </p>
          </div>

          <!-- Message -->
          <div v-else class="mt-4 rounded-2xl border border-default bg-default p-4">
            <p class="flex items-center gap-2 text-sm font-medium text-highlighted">
              <UIcon name="i-lucide-message-square" class="size-4 text-primary" />
              No file needed — just write what you want to say on stream.
            </p>
          </div>
        </div>

        <!-- Step 2 -->
        <div class="mt-6">
          <p class="flex items-center gap-2 text-sm font-semibold text-highlighted">
            <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">2</span>
            {{ mediaType === 'message' ? 'Write your message' : 'Add a note (optional)' }}
          </p>
          <div class="mt-3">
            <UTextarea
              v-model="mediaMessage"
              class="w-full"
              :rows="3"
              maxlength="500"
              :placeholder="mediaType === 'message'
                ? 'Write your shout-out for the stream…'
                : 'Say something about what you are sharing (optional)'"
              :aria-label="mediaType === 'message' ? 'Your message' : 'Add a note (optional)'"
              data-testid="media-message-input"
            />
            <p class="mt-1 text-right text-xs text-muted">{{ mediaMessage.length }}/500</p>
          </div>
        </div>

        <!-- Step 3 -->
        <div class="mt-6 rounded-2xl border border-default bg-default p-4 sm:p-5">
          <p class="flex items-center gap-2 text-sm font-semibold text-highlighted">
            <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">3</span>
            Send it
          </p>
          <div class="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div class="text-sm text-muted">
              <span class="font-bold text-highlighted">{{ formatMoney(mediaPrice, currency) }}</span>
              <span> · up to {{ mediaSeconds }} seconds</span>
              <span v-if="mediaModerated" class="mt-1 block text-xs">The streamer approves media before it appears on stream.</span>
            </div>
            <UButton
              size="lg"
              icon="i-lucide-send"
              class="min-h-12 rounded-xl px-6 text-base font-semibold"
              :loading="mediaBusy"
              :disabled="!canSendMedia"
              data-testid="media-send"
              @click="sendMedia"
            >
              Send media · {{ formatMoney(mediaPrice, currency) }}
            </UButton>
          </div>
          <p v-if="mediaMissingHint" class="mt-2 flex items-center gap-1.5 text-xs text-muted">
            <UIcon name="i-lucide-info" class="size-3.5" />
            {{ mediaMissingHint }}
          </p>
          <p v-else-if="!signedIn" class="mt-2 text-xs text-muted">Sign in above to send this.</p>
        </div>
      </section>

      <!-- Plain-language help -->
      <p class="flex items-start justify-center gap-2 pb-4 text-center text-xs leading-relaxed text-muted">
        <UIcon name="i-lucide-help-circle" class="mt-0.5 size-4 shrink-0" />
        <span>
          Need help? Pick a tab above, follow the steps and tap the orange button. If something goes wrong, we show you exactly what happened.
        </span>
      </p>
    </div>
  </main>
</template>
