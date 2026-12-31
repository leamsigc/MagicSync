<script setup lang="ts">
/**
 * Owner fan-page studio: `/app/business/[id]/live/fan`.
 *
 * Full Nuxt UI markdown editor (text + library images), dollar donations
 * (converted to integer cents for the order pipeline), location with an
 * OpenStreetMap preview, orders and moderation queue.
 */
import FanMarkdownEditor from '~/components/live/FanMarkdownEditor.vue'
import LiveStreamMap from '~/components/live/LiveStreamMap.client.vue'
import ContentImagePickerModal from '#layers/BaseConnect/app/components/connect/business/components/ContentImagePickerModal.vue'
import {
  centsToDollarInput,
  dollarsToCents,
  formatMoney,
  isDirectAudioUrl,
  isDirectVideoUrl,
  isHttpUrl,
  parseDollarAmounts,
  platformLabel,
  tipAmountsToDollarInput,
} from '~/utils/live-format'

type FanEffectKind = 'sound' | 'overlay'

interface FanEffect {
  id: string
  label: string
  description?: string
  priceCents: number
  imageUrl?: string | null
  videoUrl?: string | null
  kind?: FanEffectKind
  audioUrl?: string | null
}

interface FanEffectPack {
  id: string
  label?: string
  quantity: number
  priceCents: number
}

interface EffectDraft {
  id: string
  label: string
  description: string
  price: string
  imageUrl: string
  videoUrl: string
  kind: FanEffectKind
  audioUrl: string
}

interface PackDraft {
  id: string
  label: string
  quantity: string
  price: string
}

interface ConnectedSocial {
  platform: string
  label?: string
  accountName?: string
  url: string
}

interface FanSettings {
  currency: string
  tipAmounts: number[]
  effects: FanEffect[]
  effectPacks?: FanEffectPack[]
  media: { priceCents: number, seconds: number, moderated: boolean }
  subscriberTiers: Array<{ id: string, name: string, allowances: Record<string, number> }>
  message: string
  content: string
  accent: string
  font: string
  location: { lat: number, lng: number, label: string } | null
}

interface FanPage {
  id: string
  businessId: string
  handle: string
  enabled: boolean
  settings: FanSettings
}

interface LiveOrder {
  id: string
  kind: string
  amountCents: number
  currency: string
  state: string
  viewerId?: string
}

interface ModerationItem {
  id: string
  orderId: string
  status: string
}

const route = useRoute()
const localePath = useLocalePath()
const toast = useToast()
const businessId = computed(() => String(route.params.id ?? ''))

const {
  data: page,
  pending,
  error: loadError,
  refresh: refreshPage,
} = await useAsyncData(
  `fan-settings-${businessId.value}`,
  async () => {
    const list = await $fetch<FanPage[]>('/api/v1/live/fan', {
      query: { businessId: businessId.value },
    })
    if (list[0]) return list[0]
    return await $fetch<FanPage>('/api/v1/live/fan', {
      method: 'POST',
      body: { businessId: businessId.value },
    })
  },
  { server: false, watch: [businessId], default: () => null },
)

const { data: orders, refresh: refreshOrders } = await useFetch<LiveOrder[]>('/api/v1/live/fan/orders', {
  key: `fan-orders-${businessId.value}`,
  server: false,
  query: { businessId: businessId.value },
})

const { data: moderation, refresh: refreshModeration } = await useFetch<ModerationItem[]>('/api/v1/live/fan/moderation', {
  key: `fan-moderation-${businessId.value}`,
  server: false,
  query: { businessId: businessId.value },
})

const form = reactive({
  handle: '',
  currency: 'USD',
  tipAmounts: '1, 5, 10, 25',
  message: '',
  content: '',
  accent: '#f59e0b',
  font: 'Inter',
  mediaPrice: '10',
  mediaSeconds: 30,
  mediaModerated: true,
  enabled: true,
  locationLabel: '',
  locationLat: '',
  locationLng: '',
})

const effects = ref<EffectDraft[]>([])
const packDrafts = ref<PackDraft[]>([])
const subscriberTiers = ref<FanSettings['subscriberTiers']>([])
const connectedSocials = ref<ConnectedSocial[]>([])
const { uploadFiles: uploadAssetFiles } = useAssetManagement()

function defaultPackDrafts(): PackDraft[] {
  return [
    { id: 'pack-5', label: '5 sends', quantity: '5', price: '5' },
    { id: 'pack-10', label: '10 sends', quantity: '10', price: '5' },
  ]
}

function packsToDrafts(packs: FanEffectPack[] | undefined): PackDraft[] {
  if (!Array.isArray(packs)) return defaultPackDrafts()
  return packs.map(pack => ({
    id: pack.id,
    label: pack.label ?? '',
    quantity: String(pack.quantity),
    price: centsToDollarInput(pack.priceCents),
  }))
}

watch(page, (p) => {
  if (!p) return
  const s = p.settings
  form.handle = p.handle
  form.currency = s.currency
  form.tipAmounts = tipAmountsToDollarInput(s.tipAmounts)
  form.message = s.message
  form.content = s.content ?? ''
  form.accent = s.accent
  form.font = s.font
  form.mediaPrice = centsToDollarInput(s.media.priceCents)
  form.mediaSeconds = s.media.seconds
  form.mediaModerated = s.media.moderated
  form.enabled = p.enabled
  form.locationLabel = s.location?.label ?? ''
  form.locationLat = s.location ? String(s.location.lat) : ''
  form.locationLng = s.location ? String(s.location.lng) : ''
  effects.value = (s.effects ?? []).map(effect => ({
    id: effect.id,
    label: effect.label,
    description: effect.description ?? '',
    price: centsToDollarInput(effect.priceCents),
    imageUrl: effect.imageUrl ?? '',
    videoUrl: effect.videoUrl ?? '',
    kind: effect.kind === 'sound' ? 'sound' : 'overlay',
    audioUrl: effect.audioUrl ?? '',
  }))
  packDrafts.value = packsToDrafts(s.effectPacks)
  subscriberTiers.value = s.subscriberTiers ?? []
}, { immediate: true })

// Connected business platforms appear on the public page automatically; this
// preview is best-effort and stays empty when the endpoint is unavailable.
watch(page, async (p) => {
  if (!p?.handle) {
    connectedSocials.value = []
    return
  }
  try {
    const list = await $fetch<ConnectedSocial[]>(`/api/v1/live/fan/${p.handle}/socials`)
    connectedSocials.value = Array.isArray(list)
      ? list.filter(item => item && item.url)
      : []
  }
  catch {
    connectedSocials.value = []
  }
}, { immediate: true })

const note = ref<{ tone: 'success' | 'error', text: string } | null>(null)
const saving = ref(false)
const preview = ref(false)
const pickerOpen = ref(false)
const editorRef = ref<{ insertImage: (src: string, alt?: string) => void } | null>(null)
const effectImageTarget = ref<string | null>(null)
const effectFileInput = ref<HTMLInputElement | null>(null)
const effectUploadTarget = ref<string | null>(null)
const effectUploadingId = ref<string | null>(null)

const locationMarkers = computed(() => {
  if (form.locationLat.trim() === '' || form.locationLng.trim() === '') return []
  const lat = Number(form.locationLat)
  const lng = Number(form.locationLng)
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return []
  return [{
    id: 'fan-page-location',
    lat,
    lng,
    label: `@${form.handle || 'fan-page'}`,
    subtitle: form.locationLabel || 'Stream location',
    color: form.accent,
    live: false,
    href: `/f/${form.handle}`,
  }]
})

const publicPath = computed(() => `/f/${form.handle}`)
const travelPath = computed(() => `/t/${form.handle}`)

function openContentPicker() {
  effectImageTarget.value = null
  pickerOpen.value = true
}

function handleInsertImage(url: string) {
  const targetId = effectImageTarget.value
  if (targetId) {
    const effect = effects.value.find(item => item.id === targetId)
    if (effect) effect.imageUrl = url
    effectImageTarget.value = null
  } else {
    editorRef.value?.insertImage(url, form.handle)
  }
  pickerOpen.value = false
}

function addEffect() {
  effects.value.push({
    id: `effect-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    label: '',
    description: '',
    price: '2',
    imageUrl: '',
    videoUrl: '',
    kind: 'overlay',
    audioUrl: '',
  })
}

function removeEffect(id: string) {
  effects.value = effects.value.filter(effect => effect.id !== id)
}

function addPack() {
  packDrafts.value.push({
    id: `pack-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    label: '',
    quantity: '5',
    price: '5',
  })
}

function removePack(id: string) {
  packDrafts.value = packDrafts.value.filter(pack => pack.id !== id)
}

function pickEffectImage(id: string) {
  effectImageTarget.value = id
  pickerOpen.value = true
}

function uploadEffectImage(id: string) {
  effectUploadTarget.value = id
  effectFileInput.value?.click()
}

async function handleEffectFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  const targetId = effectUploadTarget.value
  input.value = ''
  effectUploadTarget.value = null
  if (!file || !targetId) return
  const effect = effects.value.find(item => item.id === targetId)
  if (!effect) return
  effectUploadingId.value = targetId
  try {
    const uploaded = await uploadAssetFiles([file], businessId.value)
    const url = uploaded[0]?.url
    if (!url) {
      note.value = { tone: 'error', text: 'Image upload failed. Try again or pick an existing asset.' }
      return
    }
    effect.imageUrl = url
    toast.add({ title: 'Effect image uploaded', icon: 'i-lucide-check', color: 'success' })
  } catch (err: unknown) {
    const text = err instanceof Error ? err.message : 'Image upload failed'
    note.value = { tone: 'error', text }
  } finally {
    effectUploadingId.value = null
  }
}

async function save() {
  note.value = null
  const tipAmounts = parseDollarAmounts(form.tipAmounts)
  if (!tipAmounts.length) {
    note.value = { tone: 'error', text: 'Enter at least one tip amount in dollars, for example 1, 5, 10, 25.' }
    return
  }
  const mediaPriceCents = dollarsToCents(form.mediaPrice)
  if (!mediaPriceCents) {
    note.value = { tone: 'error', text: 'Enter the media price in dollars, for example 10.' }
    return
  }
  let location: FanSettings['location'] = null
  if (form.locationLabel.trim() || form.locationLat.trim() || form.locationLng.trim()) {
    const lat = Number(form.locationLat)
    const lng = Number(form.locationLng)
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      note.value = { tone: 'error', text: 'Enter a valid latitude (-90 to 90) and longitude (-180 to 180).' }
      return
    }
    location = { label: form.locationLabel.trim(), lat, lng }
  }
  const cleanEffects: Array<{
    id: string
    label: string
    description: string
    priceCents: number
    imageUrl: string | null
    videoUrl: string | null
    kind: FanEffectKind
    audioUrl: string | null
  }> = []
  for (const effect of effects.value) {
    const label = effect.label.trim()
    if (!label) {
      note.value = { tone: 'error', text: 'Every effect needs a title.' }
      return
    }
    const priceCents = dollarsToCents(effect.price)
    if (!priceCents) {
      note.value = { tone: 'error', text: `Enter a dollar price for the "${label}" effect.` }
      return
    }
    const kind: FanEffectKind = effect.kind === 'sound' ? 'sound' : 'overlay'
    const audioUrl = effect.audioUrl.trim()
    if (kind === 'sound') {
      if (!audioUrl) {
        note.value = { tone: 'error', text: `Add a sound URL for the "${label}" sound effect, for example https://example.com/sound.mp3.` }
        return
      }
      if (!isHttpUrl(audioUrl)) {
        note.value = { tone: 'error', text: `The "${label}" sound URL must start with http:// or https://.` }
        return
      }
    }
    const videoUrl = effect.videoUrl.trim()
    if (kind === 'overlay' && videoUrl && !/^https?:\/\//i.test(videoUrl)) {
      note.value = { tone: 'error', text: `The "${label}" preview video must be an external http(s) URL.` }
      return
    }
    cleanEffects.push({
      id: effect.id,
      label,
      description: effect.description.trim(),
      priceCents,
      imageUrl: effect.imageUrl.trim() || null,
      videoUrl: kind === 'overlay' ? videoUrl || null : null,
      kind,
      audioUrl: kind === 'sound' ? audioUrl : null,
    })
  }

  const cleanPacks: Array<{ id: string, label: string, quantity: number, priceCents: number }> = []
  const seenPackIds = new Set<string>()
  for (const pack of packDrafts.value) {
    const rawQuantity = Number(pack.quantity)
    if (!Number.isInteger(rawQuantity) || rawQuantity < 1 || rawQuantity > 100) {
      note.value = { tone: 'error', text: 'Each effect pack needs a whole number of sends between 1 and 100.' }
      return
    }
    const quantity = rawQuantity
    const priceCents = dollarsToCents(pack.price)
    if (!priceCents) {
      note.value = { tone: 'error', text: `Enter a dollar price for the ${quantity}-send pack, for example 5.` }
      return
    }
    const id = pack.id && !seenPackIds.has(pack.id)
      ? pack.id
      : `pack-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    seenPackIds.add(id)
    cleanPacks.push({
      id,
      label: pack.label.trim() || `${quantity} send${quantity === 1 ? '' : 's'}`,
      quantity,
      priceCents,
    })
  }
  saving.value = true
  try {
    await $fetch('/api/v1/live/fan', {
      method: 'PUT',
      body: {
        businessId: businessId.value,
        handle: form.handle.trim().toLowerCase(),
        enabled: form.enabled,
        settings: {
          currency: form.currency.trim().toUpperCase(),
          tipAmounts,
          effects: cleanEffects,
          effectPacks: cleanPacks,
          media: {
            priceCents: mediaPriceCents,
            seconds: Number(form.mediaSeconds) || 30,
            moderated: form.mediaModerated,
          },
          subscriberTiers: subscriberTiers.value,
          message: form.message,
          content: form.content,
          accent: form.accent,
          font: form.font,
          location,
        },
      },
    })
    note.value = { tone: 'success', text: 'Saved. Your public fan page is up to date.' }
    toast.add({ title: 'Fan page saved', icon: 'i-lucide-check', color: 'success' })
    await refreshPage()
    await Promise.all([refreshOrders(), refreshModeration()])
  } catch (err: unknown) {
    const text = err instanceof Error ? err.message : 'Save failed'
    note.value = { tone: 'error', text }
    toast.add({ title: 'Could not save fan page', description: text, icon: 'i-lucide-x', color: 'error' })
  } finally {
    saving.value = false
  }
}

async function review(id: string, decision: 'approved' | 'rejected') {
  await $fetch(`/api/v1/live/fan/moderation/${id}`, { method: 'PUT', body: { decision } })
  await refreshModeration()
}
</script>

<template>
  <div class="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 lg:px-8">
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <div class="flex items-center gap-2">
          <h1 class="text-2xl font-bold text-highlighted">Fan page</h1>
          <UBadge v-if="page" :color="form.enabled ? 'success' : 'neutral'" variant="subtle" size="sm">
            {{ form.enabled ? 'Published' : 'Hidden' }}
          </UBadge>
        </div>
        <p class="mt-1 max-w-2xl text-sm text-muted">
          Customize your public fan page with the markdown editor, set dollar donations and show where you are streaming.
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <UButton
          :to="localePath(`/app/business/${businessId}/live/places`)"
          variant="outline"
          color="neutral"
          icon="i-lucide-map-pin"
          label="Places"
        />
        <UButton
          :to="localePath(`/app/business/${businessId}/live/remote`)"
          variant="outline"
          color="neutral"
          icon="i-lucide-monitor"
          label="Remote"
        />
        <UButton
          :to="publicPath"
          target="_blank"
          variant="outline"
          color="neutral"
          icon="i-lucide-external-link"
          label="View public page"
        />
        <UButton icon="i-lucide-save" :loading="saving" data-testid="fan-save" @click="save">
          Save fan page
        </UButton>
      </div>
    </div>

    <UAlert v-if="loadError" color="error" variant="soft" icon="i-lucide-triangle-alert" :title="`Could not load fan page: ${loadError.message}`" />
    <UAlert
      v-if="note"
      :color="note.tone === 'success' ? 'success' : 'error'"
      variant="soft"
      :icon="note.tone === 'success' ? 'i-lucide-circle-check' : 'i-lucide-triangle-alert'"
      :title="note.text"
      data-testid="fan-note"
    />

    <div v-if="pending && !page" class="flex items-center gap-2 text-sm text-muted">
      <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" /> Loading fan page…
    </div>

    <div v-else class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div class="space-y-6">
        <UCard>
          <template #header>
            <div class="flex items-center gap-2">
              <UIcon name="i-lucide-user-round" class="size-4 text-muted" />
              <h2 class="font-semibold text-highlighted">Page basics</h2>
            </div>
          </template>
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField label="Handle" name="handle" class="sm:col-span-2">
              <UInput v-model="form.handle" class="w-full" placeholder="your-handle" data-testid="fan-handle" />
              <template #hint>
                Public links: <NuxtLink :to="publicPath" class="underline">{{ publicPath }}</NuxtLink>
                · <NuxtLink :to="travelPath" class="underline">{{ travelPath }}</NuxtLink>
              </template>
            </UFormField>
            <UFormField label="Short message" name="message" class="sm:col-span-2">
              <UInput v-model="form.message" maxlength="500" class="w-full" placeholder="Say something nice to your viewers" data-testid="fan-message" />
            </UFormField>
            <UFormField label="Accent color" name="accent">
              <div class="flex items-center gap-2">
                <input v-model="form.accent" type="color" class="h-9 w-12 cursor-pointer rounded border border-default bg-transparent p-0.5" aria-label="Accent color">
                <UInput v-model="form.accent" class="w-full font-mono" />
              </div>
            </UFormField>
            <UFormField label="Font" name="font">
              <UInput v-model="form.font" class="w-full" placeholder="Inter" />
            </UFormField>
            <div class="flex items-center justify-between rounded-xl border border-default p-3 sm:col-span-2">
              <div>
                <p class="text-sm font-medium text-highlighted">Fan page enabled</p>
                <p class="text-xs text-muted">When off, the public fan page and streamer directory hide it.</p>
              </div>
              <USwitch v-model="form.enabled" data-testid="fan-enabled" />
            </div>
          </div>
        </UCard>

        <UCard>
          <template #header>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <UIcon name="i-lucide-pen-line" class="size-4 text-muted" />
                <h2 class="font-semibold text-highlighted">Page content</h2>
              </div>
              <div class="flex items-center gap-2">
                <UButton
                  size="xs"
                  variant="outline"
                  color="neutral"
                  icon="i-lucide-photo"
                  data-testid="fan-insert-image"
                  @click="openContentPicker"
                >
                  Insert image
                </UButton>
                <UButton
                  size="xs"
                  variant="outline"
                  color="neutral"
                  icon="i-lucide-upload"
                  :to="localePath('/app/media/upload')"
                  target="_blank"
                >
                  Upload media
                </UButton>
                <UButton
                  size="xs"
                  :variant="preview ? 'solid' : 'soft'"
                  :icon="preview ? 'i-lucide-pencil' : 'i-lucide-eye'"
                  data-testid="fan-preview-toggle"
                  @click="preview = !preview"
                >
                  {{ preview ? 'Edit' : 'Preview' }}
                </UButton>
              </div>
            </div>
          </template>

          <p class="mb-3 text-xs text-muted">
            Full markdown: headings, lists, quotes, links, code blocks and images. Images picked from your media library are inserted where your cursor is.
          </p>
          <ClientOnly>
            <div v-if="preview" class="prose prose-sm max-w-none rounded-xl border border-default p-4 min-h-[260px]" data-testid="fan-content-preview">
              <Markdown v-if="form.content.trim()" :value="form.content" />
              <p v-else class="text-sm text-muted">Nothing to preview yet.</p>
            </div>
            <FanMarkdownEditor v-else ref="editorRef" v-model="form.content" :disabled="saving" />
            <template #fallback>
              <div class="flex min-h-[260px] items-center justify-center rounded-xl border border-dashed border-default text-sm text-muted">
                Loading markdown editor…
              </div>
            </template>
          </ClientOnly>
        </UCard>

        <UCard>
          <template #header>
            <div class="flex items-center gap-2">
              <UIcon name="i-lucide-hand-coins" class="size-4 text-muted" />
              <h2 class="font-semibold text-highlighted">Donations & media</h2>
              <UBadge color="neutral" variant="subtle" size="sm">Dollars ({{ form.currency || 'USD' }})</UBadge>
            </div>
          </template>
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField label="Currency code" name="currency">
              <UInput v-model="form.currency" maxlength="3" class="w-full" placeholder="USD" />
            </UFormField>
            <UFormField label="Tip amounts in dollars" name="tipAmounts" hint="Comma-separated, e.g. 1, 5, 10, 25">
              <UInput v-model="form.tipAmounts" class="w-full" placeholder="1, 5, 10, 25" data-testid="fan-tip-amounts" />
            </UFormField>
            <UFormField label="Media price in dollars" name="mediaPrice">
              <UInput v-model="form.mediaPrice" type="number" min="0.5" step="0.01" class="w-full" placeholder="10" data-testid="fan-media-price" />
            </UFormField>
            <UFormField label="Media max seconds" name="mediaSeconds">
              <UInput v-model.number="form.mediaSeconds" type="number" min="1" class="w-full" />
            </UFormField>
            <div class="flex items-center justify-between rounded-xl border border-default p-3 sm:col-span-2">
              <div>
                <p class="text-sm font-medium text-highlighted">Moderate media</p>
                <p class="text-xs text-muted">Media waits for approval before it is shown.</p>
              </div>
              <USwitch v-model="form.mediaModerated" />
            </div>
          </div>
        </UCard>

        <UCard>
          <template #header>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <UIcon name="i-lucide-sparkles" class="size-4 text-muted" />
                <h2 class="font-semibold text-highlighted">Effects</h2>
                <UBadge color="neutral" variant="subtle" size="sm">{{ effects.length }}</UBadge>
              </div>
              <UButton
                size="xs"
                icon="i-lucide-plus"
                data-testid="effect-add"
                @click="addEffect"
              >
                Add effect
              </UButton>
            </div>
          </template>
          <p class="mb-4 text-xs leading-relaxed text-muted">
            Add as many effects as you want. Choose <strong class="font-semibold text-toned">Overlay effect</strong> to show a picture or video on screen, or <strong class="font-semibold text-toned">Sound effect</strong> to play a sound. Every effect also has a title, description and price in {{ form.currency || 'USD' }}.
          </p>
          <div v-if="!effects.length" class="rounded-xl border border-dashed border-default p-6 text-center text-sm text-muted">
            No effects yet. Click “Add effect” to create your first one, like Sparkles ($2) or Confetti ($5).
          </div>
          <div v-else class="space-y-4">
            <div
              v-for="(effect, index) in effects"
              :key="effect.id"
              class="rounded-2xl border border-default p-4"
              :data-testid="`effect-row-${index}`"
            >
              <div class="flex items-start justify-between gap-2">
                <p class="text-sm font-semibold text-highlighted">Effect {{ index + 1 }}</p>
                <UButton
                  size="xs"
                  variant="ghost"
                  color="error"
                  icon="i-lucide-trash-2"
                  data-testid="effect-remove"
                  @click="removeEffect(effect.id)"
                >
                  Remove
                </UButton>
              </div>

              <div class="mt-3">
                <p class="mb-1.5 text-sm font-medium text-highlighted">Effect type</p>
                <div
                  class="grid gap-2 sm:grid-cols-2"
                  role="group"
                  aria-label="Effect type"
                  :data-testid="`effect-kind-${index}`"
                >
                  <UButton
                    block
                    size="md"
                    class="h-auto min-h-12 justify-start rounded-xl px-3 py-2.5 text-left"
                    :variant="effect.kind !== 'sound' ? 'solid' : 'outline'"
                    :color="effect.kind !== 'sound' ? 'primary' : 'neutral'"
                    icon="i-lucide-sparkles"
                    :aria-pressed="effect.kind !== 'sound'"
                    :data-testid="`effect-kind-overlay-${index}`"
                    @click="effect.kind = 'overlay'"
                  >
                    <span class="block">
                      <span class="block text-sm font-semibold">Overlay effect</span>
                      <span class="block text-xs font-normal opacity-80">Shows a picture or video on screen</span>
                    </span>
                  </UButton>
                  <UButton
                    block
                    size="md"
                    class="h-auto min-h-12 justify-start rounded-xl px-3 py-2.5 text-left"
                    :variant="effect.kind === 'sound' ? 'solid' : 'outline'"
                    :color="effect.kind === 'sound' ? 'primary' : 'neutral'"
                    icon="i-lucide-volume-2"
                    :aria-pressed="effect.kind === 'sound'"
                    :data-testid="`effect-kind-sound-${index}`"
                    @click="effect.kind = 'sound'"
                  >
                    <span class="block">
                      <span class="block text-sm font-semibold">Sound effect</span>
                      <span class="block text-xs font-normal opacity-80">Plays a sound</span>
                    </span>
                  </UButton>
                </div>
              </div>

              <div class="mt-3 grid gap-4 sm:grid-cols-2">
                <UFormField label="Title" required>
                  <UInput
                    v-model="effect.label"
                    class="w-full"
                    maxlength="80"
                    placeholder="Sparkles"
                    :data-testid="`effect-title-${index}`"
                  />
                </UFormField>
                <UFormField label="Price in dollars" required>
                  <UInput
                    v-model="effect.price"
                    type="number"
                    min="0.5"
                    step="0.01"
                    class="w-full"
                    placeholder="2"
                    :data-testid="`effect-price-${index}`"
                  />
                </UFormField>
                <UFormField label="Description" class="sm:col-span-2">
                  <UTextarea
                    v-model="effect.description"
                    class="w-full"
                    :rows="2"
                    maxlength="500"
                    placeholder="Golden sparkles burst across the screen"
                    :data-testid="`effect-description-${index}`"
                  />
                </UFormField>
                <template v-if="effect.kind !== 'sound'">
                  <UFormField label="Preview image" hint="Asset library or upload" class="sm:col-span-2">
                    <div class="space-y-2">
                      <div v-if="effect.imageUrl" class="flex items-center gap-3 rounded-xl border border-default p-2">
                        <img
                          :src="effect.imageUrl"
                          :alt="effect.label || 'Effect preview'"
                          class="h-16 w-24 rounded-lg object-cover"
                          :data-testid="`effect-image-preview-${index}`"
                        >
                        <code class="min-w-0 flex-1 truncate text-[11px] text-muted">{{ effect.imageUrl }}</code>
                        <UButton size="xs" variant="ghost" color="neutral" icon="i-lucide-x" @click="effect.imageUrl = ''">
                          Clear
                        </UButton>
                      </div>
                      <div class="flex flex-wrap gap-2">
                        <UButton
                          size="xs"
                          variant="outline"
                          color="neutral"
                          icon="i-lucide-image"
                          :data-testid="`effect-pick-image-${index}`"
                          @click="pickEffectImage(effect.id)"
                        >
                          Choose asset
                        </UButton>
                        <UButton
                          size="xs"
                          variant="outline"
                          color="neutral"
                          icon="i-lucide-upload"
                          :loading="effectUploadingId === effect.id"
                          :data-testid="`effect-upload-image-${index}`"
                          @click="uploadEffectImage(effect.id)"
                        >
                          Upload image
                        </UButton>
                      </div>
                    </div>
                  </UFormField>
                  <UFormField
                    label="Preview video URL"
                    hint="Hosted elsewhere: YouTube, Vimeo or a direct .mp4/.webm link"
                    class="sm:col-span-2"
                  >
                    <UInput
                      v-model="effect.videoUrl"
                      class="w-full"
                      type="url"
                      placeholder="https://www.youtube.com/watch?v=…"
                      :data-testid="`effect-video-${index}`"
                    />
                    <div v-if="effect.videoUrl" class="mt-2">
                      <video
                        v-if="isDirectVideoUrl(effect.videoUrl)"
                        :src="effect.videoUrl"
                        :poster="effect.imageUrl || undefined"
                        controls
                        preload="none"
                        class="max-h-48 w-full rounded-xl border border-default bg-black"
                      />
                      <a
                        v-else
                        :href="effect.videoUrl"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="inline-flex items-center gap-1 text-xs text-primary underline"
                      >
                        <UIcon name="i-lucide-external-link" class="size-3.5" /> Open preview video
                      </a>
                    </div>
                  </UFormField>
                </template>

                <UFormField
                  v-else
                  label="Sound URL (mp3/wav/ogg hosted externally)"
                  hint="Direct audio file link, for example https://example.com/sound.mp3"
                  class="sm:col-span-2"
                  required
                >
                  <UInput
                    v-model="effect.audioUrl"
                    class="w-full"
                    type="url"
                    placeholder="https://example.com/sound.mp3"
                    :data-testid="`effect-audio-${index}`"
                  />
                  <div v-if="effect.audioUrl" class="mt-2">
                    <audio
                      v-if="isDirectAudioUrl(effect.audioUrl)"
                      :src="effect.audioUrl"
                      controls
                      preload="none"
                      class="w-full rounded-xl border border-default"
                    />
                    <a
                      v-else-if="isHttpUrl(effect.audioUrl)"
                      :href="effect.audioUrl"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="inline-flex items-center gap-1 text-xs text-primary underline"
                    >
                      <UIcon name="i-lucide-external-link" class="size-3.5" /> Open sound
                    </a>
                    <p v-else class="text-xs text-muted">
                      Paste a full link starting with http:// or https://.
                    </p>
                  </div>
                </UFormField>
              </div>
            </div>
          </div>
          <input
            ref="effectFileInput"
            type="file"
            accept="image/*"
            class="hidden"
            data-testid="effect-file-input"
            @change="handleEffectFile"
          >
        </UCard>

        <UCard>
          <template #header>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <UIcon name="i-lucide-package" class="size-4 text-muted" />
                <h2 class="font-semibold text-highlighted">Effect send packs</h2>
                <UBadge color="neutral" variant="subtle" size="sm">{{ packDrafts.length }}</UBadge>
              </div>
              <UButton
                size="xs"
                icon="i-lucide-plus"
                data-testid="pack-add"
                @click="addPack"
              >
                Add pack
              </UButton>
            </div>
          </template>
          <p class="mb-4 text-xs leading-relaxed text-muted">
            Sell bundles of effect sends. Fans buy a pack once, then use one send at a time whenever they want. Defaults are 5 sends for $5 and 10 sends for $5.
          </p>
          <div v-if="!packDrafts.length" class="rounded-xl border border-dashed border-default p-6 text-center text-sm text-muted">
            No packs yet. Click “Add pack” to offer a bundle of effect sends.
          </div>
          <div v-else class="space-y-4">
            <div
              v-for="(pack, index) in packDrafts"
              :key="pack.id"
              class="rounded-2xl border border-default p-4"
              :data-testid="`pack-row-${index}`"
            >
              <div class="flex items-start justify-between gap-2">
                <p class="text-sm font-semibold text-highlighted">Pack {{ index + 1 }}</p>
                <UButton
                  size="xs"
                  variant="ghost"
                  color="error"
                  icon="i-lucide-trash-2"
                  data-testid="pack-remove"
                  @click="removePack(pack.id)"
                >
                  Remove
                </UButton>
              </div>
              <div class="mt-3 grid gap-4 sm:grid-cols-3">
                <UFormField label="Sends per pack" required hint="1 to 100">
                  <UInput
                    v-model="pack.quantity"
                    type="number"
                    min="1"
                    max="100"
                    step="1"
                    class="w-full"
                    placeholder="5"
                    :data-testid="`pack-quantity-${index}`"
                  />
                </UFormField>
                <UFormField label="Price in dollars" required>
                  <UInput
                    v-model="pack.price"
                    type="number"
                    min="0.5"
                    step="0.01"
                    class="w-full"
                    placeholder="5"
                    :data-testid="`pack-price-${index}`"
                  />
                </UFormField>
                <UFormField label="Label (optional)" hint="Shown to fans">
                  <UInput
                    v-model="pack.label"
                    class="w-full"
                    maxlength="60"
                    placeholder="5 sends"
                    :data-testid="`pack-label-${index}`"
                  />
                </UFormField>
              </div>
              <p class="mt-2 text-xs text-muted">
                Fans see:
                <span class="font-medium text-highlighted">
                  {{ Number(pack.quantity) > 0 ? `${Math.trunc(Number(pack.quantity))} send${Math.trunc(Number(pack.quantity)) === 1 ? '' : 's'}` : 'Pack' }} — {{ formatMoney(dollarsToCents(pack.price), form.currency || 'USD') }}
                </span>
              </p>
            </div>
          </div>
        </UCard>

        <UCard>
          <template #header>
            <div class="flex items-center gap-2">
              <UIcon name="i-lucide-map-pin" class="size-4 text-muted" />
              <h2 class="font-semibold text-highlighted">Stream location</h2>
            </div>
          </template>
          <p class="mb-4 text-xs text-muted">
            Add a location to show a pin on the public OpenStreetMap live map and streamer directory. Leave all fields empty to stay off the map.
          </p>
          <div class="grid gap-4 sm:grid-cols-3">
            <UFormField label="Place label" name="locationLabel" class="sm:col-span-3">
              <UInput v-model="form.locationLabel" class="w-full" placeholder="Berlin, DE" data-testid="fan-location-label" />
            </UFormField>
            <UFormField label="Latitude" name="locationLat">
              <UInput v-model="form.locationLat" type="number" step="any" min="-90" max="90" class="w-full" placeholder="52.52" data-testid="fan-location-lat" />
            </UFormField>
            <UFormField label="Longitude" name="locationLng">
              <UInput v-model="form.locationLng" type="number" step="any" min="-180" max="180" class="w-full" placeholder="13.40" data-testid="fan-location-lng" />
            </UFormField>
            <div class="flex items-end">
              <UButton
                variant="ghost"
                color="neutral"
                size="sm"
                icon="i-lucide-locate-fixed"
                label="Clear location"
                @click="form.locationLabel = ''; form.locationLat = ''; form.locationLng = ''"
              />
            </div>
          </div>
          <div v-if="locationMarkers.length" class="mt-4">
            <LiveStreamMap :markers="locationMarkers" height="260px" :fit="false" />
          </div>
        </UCard>
      </div>

      <aside class="space-y-6">
        <UCard>
          <template #header>
            <div class="flex items-center gap-2">
              <UIcon name="i-lucide-eye" class="size-4 text-muted" />
              <h2 class="font-semibold text-highlighted">Public preview</h2>
            </div>
          </template>
          <div class="space-y-3">
            <div
              class="rounded-2xl border border-default p-4"
              :style="{ background: `linear-gradient(135deg, ${form.accent}22, transparent)` }"
            >
              <div class="flex items-center gap-3">
                <div
                  class="flex size-11 items-center justify-center rounded-full text-base font-bold text-white"
                  :style="{ background: form.accent }"
                >
                  {{ (form.handle || '?').slice(0, 1).toUpperCase() }}
                </div>
                <div class="min-w-0">
                  <p class="truncate text-base font-bold" :style="{ color: form.accent }">@{{ form.handle || 'your-handle' }}</p>
                  <p class="truncate text-xs text-muted">{{ form.message || 'Your short message' }}</p>
                </div>
              </div>
              <p v-if="form.locationLabel" class="mt-3 text-xs text-muted">📍 {{ form.locationLabel }}</p>
            </div>
            <div class="flex flex-wrap gap-2 text-xs">
              <UButton size="xs" variant="outline" color="neutral" :to="publicPath" target="_blank" icon="lucide:external-link">Fan page</UButton>
              <UButton size="xs" variant="outline" color="neutral" :to="travelPath" target="_blank" icon="lucide:map">Travel map</UButton>
            </div>
            <p class="text-xs text-muted">
              Tips shown in dollars:
              <span class="font-medium text-highlighted">
                {{ parseDollarAmounts(form.tipAmounts).map(c => formatMoney(c, form.currency || 'USD')).join(' · ') || '—' }}
              </span>
            </p>
          </div>
        </UCard>

        <UCard>
          <template #header>
            <div class="flex items-center gap-2">
              <UIcon name="i-lucide-share-2" class="size-4 text-muted" />
              <h2 class="font-semibold text-highlighted">Connected platforms</h2>
            </div>
          </template>
          <p class="text-xs leading-relaxed text-muted">
            Twitch, YouTube, Facebook, Kick, TikTok and Instagram accounts connected for this business show as buttons on your public fan page automatically. Nothing to set up here.
          </p>
          <div v-if="connectedSocials.length" class="mt-3 flex flex-wrap gap-1.5" data-testid="fan-connected-socials">
            <UBadge
              v-for="social in connectedSocials"
              :key="`${social.platform}-${social.url}`"
              color="neutral"
              variant="subtle"
              size="sm"
            >
              {{ social.label || platformLabel(social.platform) }}<template v-if="social.accountName"> · {{ social.accountName }}</template>
            </UBadge>
          </div>
          <p v-else class="mt-2 text-xs font-medium text-muted">
            No connected platform accounts found yet.
          </p>
          <UButton
            class="mt-3 min-h-10"
            size="sm"
            variant="outline"
            color="neutral"
            icon="i-lucide-external-link"
            :to="publicPath"
            target="_blank"
          >
            See them on the public page
          </UButton>
        </UCard>

        <UCard>
          <template #header>
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <UIcon name="i-lucide-receipt" class="size-4 text-muted" />
                <h2 class="font-semibold text-highlighted">Recent donations</h2>
              </div>
              <UBadge color="neutral" variant="subtle" size="sm">{{ orders?.length ?? 0 }}</UBadge>
            </div>
          </template>
          <ul class="space-y-2 text-sm">
            <li v-for="order in orders ?? []" :key="order.id" class="flex items-center justify-between gap-2 rounded-lg border border-default px-3 py-2">
              <div class="min-w-0">
                <p class="font-medium capitalize text-highlighted">{{ order.kind }}</p>
                <p class="truncate text-xs text-muted">{{ order.state }} · {{ order.viewerId || 'anonymous' }}</p>
              </div>
              <span class="shrink-0 font-semibold tabular-nums text-highlighted">{{ formatMoney(order.amountCents, order.currency) }}</span>
            </li>
            <li v-if="!orders?.length" class="text-sm text-muted">No donations yet.</li>
          </ul>
        </UCard>

        <UCard>
          <template #header>
            <div class="flex items-center gap-2">
              <UIcon name="i-lucide-shield-check" class="size-4 text-muted" />
              <h2 class="font-semibold text-highlighted">Moderation queue</h2>
            </div>
          </template>
          <ul class="space-y-2 text-sm">
            <li v-for="item in moderation ?? []" :key="item.id" class="flex items-center justify-between gap-2 rounded-lg border border-default px-3 py-2">
              <span class="truncate text-muted">Order {{ item.orderId.slice(0, 8) }}… · {{ item.status }}</span>
              <div v-if="item.status === 'pending'" class="flex gap-1">
                <UButton size="xs" color="success" variant="soft" @click="review(item.id, 'approved')">Approve</UButton>
                <UButton size="xs" color="error" variant="soft" @click="review(item.id, 'rejected')">Reject</UButton>
              </div>
            </li>
            <li v-if="!moderation?.length" class="text-sm text-muted">Queue is empty.</li>
          </ul>
        </UCard>

        <UCard>
          <template #header>
            <div class="flex items-center gap-2">
              <UIcon name="i-lucide-compass" class="size-4 text-muted" />
              <h2 class="font-semibold text-highlighted">Livestream pages</h2>
            </div>
          </template>
          <div class="flex flex-col gap-2">
            <UButton class="w-full justify-start" variant="outline" color="neutral" icon="i-lucide-radio" to="/livestreamers" target="_blank">Explore streamers</UButton>
            <UButton class="w-full justify-start" variant="outline" color="neutral" icon="i-lucide-map" to="/live-map" target="_blank">Public live map</UButton>
            <UButton class="w-full justify-start" variant="outline" color="neutral" icon="i-lucide-layout-dashboard" :to="localePath('/app/live')">Livestream dashboard</UButton>
          </div>
        </UCard>
      </aside>
    </div>

    <ContentImagePickerModal v-model:open="pickerOpen" :business-id="businessId" @select="handleInsertImage" />
  </div>
</template>
