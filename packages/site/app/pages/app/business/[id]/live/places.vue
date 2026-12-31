<script setup lang="ts">
/**
 * Owner places studio: `/app/business/[id]/live/places`.
 *
 * Create/edit/delete/publish places, see them on an OpenStreetMap map and
 * import KML. Public places appear on `/t/[handle]`.
 */
import LiveStreamMap from '~/components/live/LiveStreamMap.client.vue'

interface Place {
  id: string
  lat: number
  lng: number
  name: string
  date?: string | null
  text?: string | null
  picture?: string | null
  verified?: boolean
  isPublic?: boolean
  startsAt?: string | null
  tags?: string[]
}

interface FanPage {
  handle: string
  enabled: boolean
}

const route = useRoute()
const localePath = useLocalePath()
const businessId = computed(() => String(route.params.id ?? ''))

const { data: places, refresh, pending } = await useFetch<Place[]>('/api/v1/live/places', {
  key: `places-${businessId.value}`,
  server: false,
  query: { businessId: businessId.value },
})

const { data: fanPages } = await useFetch<FanPage[]>('/api/v1/live/fan', {
  key: `places-fan-page-${businessId.value}`,
  server: false,
  query: { businessId: businessId.value },
})

const fanHandle = computed(() => fanPages.value?.[0]?.handle ?? '')
const travelPath = computed(() => fanHandle.value ? `/t/${fanHandle.value}` : '/app/live')

const form = reactive({
  id: '',
  lat: 52.52,
  lng: 13.4,
  name: '',
  date: '',
  text: '',
  picture: '',
  verified: false,
  isPublic: false,
  startsAt: '',
  tags: '',
})
const kml = ref('')
const notice = ref<{ tone: 'success' | 'error', text: string } | null>(null)
const saving = ref(false)

const markers = computed(() => [
  ...(places.value ?? []).map(place => ({
    id: place.id,
    lat: Number(place.lat),
    lng: Number(place.lng),
    label: place.name,
    subtitle: `${place.isPublic ? 'Public' : 'Draft'}${place.verified ? ' · Verified' : ''} · ${place.lat}, ${place.lng}`,
    color: place.isPublic ? '#2563eb' : '#94a3b8',
    live: false,
    href: fanHandle.value ? `/t/${fanHandle.value}` : undefined,
  })),
  ...(form.id && Number.isFinite(Number(form.lat)) && Number.isFinite(Number(form.lng))
    ? [{
        id: 'editing-place',
        lat: Number(form.lat),
        lng: Number(form.lng),
        label: `Editing: ${form.name || 'new place'}`,
        subtitle: 'Current form position',
        color: '#f59e0b',
        live: false,
      }]
    : []),
])

function edit(place: Place) {
  form.id = place.id
  form.lat = Number(place.lat)
  form.lng = Number(place.lng)
  form.name = place.name
  form.date = place.date ?? ''
  form.text = place.text ?? ''
  form.picture = place.picture ?? ''
  form.verified = Boolean(place.verified)
  form.isPublic = Boolean(place.isPublic)
  form.startsAt = place.startsAt ? new Date(String(place.startsAt)).toISOString().slice(0, 16) : ''
  form.tags = Array.isArray(place.tags) ? place.tags.join(', ') : ''
  notice.value = null
}

function reset() {
  Object.assign(form, {
    id: '',
    lat: 52.52,
    lng: 13.4,
    name: '',
    date: '',
    text: '',
    picture: '',
    verified: false,
    isPublic: false,
    startsAt: '',
    tags: '',
  })
}

async function save() {
  notice.value = null
  if (!form.name.trim()) {
    notice.value = { tone: 'error', text: 'Enter a name for this place.' }
    return
  }
  saving.value = true
  const body = {
    lat: Number(form.lat),
    lng: Number(form.lng),
    name: form.name.trim(),
    date: form.date || null,
    text: form.text || null,
    picture: form.picture || null,
    verified: form.verified,
    isPublic: form.isPublic,
    startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : null,
    tags: form.tags.split(',').map(t => t.trim()).filter(Boolean),
  }
  try {
    if (form.id) {
      await $fetch(`/api/v1/live/places/${form.id}`, { method: 'PUT', body })
    } else {
      await $fetch('/api/v1/live/places', { method: 'POST', body: { ...body, businessId: businessId.value } })
    }
    notice.value = { tone: 'success', text: form.id ? 'Place updated.' : 'Place created.' }
    reset()
    await refresh()
  } catch (err: unknown) {
    notice.value = { tone: 'error', text: err instanceof Error ? err.message : 'Save failed' }
  } finally {
    saving.value = false
  }
}

async function remove(id: string) {
  await $fetch(`/api/v1/live/places/${id}`, { method: 'DELETE' })
  await refresh()
}

async function togglePublish(place: Place) {
  await $fetch(`/api/v1/live/places/${place.id}/publish`, { method: 'POST', body: { isPublic: !place.isPublic } })
  await refresh()
}

async function importKml() {
  notice.value = null
  if (!kml.value.trim()) {
    notice.value = { tone: 'error', text: 'Paste KML XML first.' }
    return
  }
  try {
    const result = await $fetch('/api/v1/live/places/import', {
      method: 'POST',
      body: { businessId: businessId.value, kml: kml.value },
    }) as { imported: number }
    notice.value = { tone: 'success', text: `Imported ${result.imported} places.` }
    kml.value = ''
    await refresh()
  } catch (err: unknown) {
    notice.value = { tone: 'error', text: err instanceof Error ? err.message : 'Import failed' }
  }
}
</script>

<template>
  <div class="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 lg:px-8">
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold text-highlighted">Places</h1>
        <p class="mt-1 max-w-2xl text-sm text-muted">
          Add the places you visit, publish them and see them on the public OpenStreetMap travel map.
        </p>
      </div>
      <div class="flex flex-wrap gap-2">
        <UButton
          :to="travelPath"
          target="_blank"
          variant="outline"
          color="neutral"
          icon="i-lucide-map"
          :disabled="!fanHandle"
          label="Public travel map"
        />
        <UButton
          :to="localePath(`/app/business/${businessId}/live/fan`)"
          variant="outline"
          color="neutral"
          icon="i-lucide-star"
          label="Fan page"
        />
        <UButton
          :to="localePath('/app/live')"
          variant="ghost"
          color="neutral"
          icon="i-lucide-layout-dashboard"
          label="Livestream hub"
        />
      </div>
    </div>

    <UAlert v-if="notice" :color="notice.tone === 'success' ? 'success' : 'error'" variant="soft" :title="notice.text" />

    <UCard>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <UIcon name="i-lucide-map-pinned" class="size-4 text-muted" />
            <h2 class="font-semibold text-highlighted">Map</h2>
          </div>
          <span class="text-xs text-muted">{{ places?.length ?? 0 }} place{{ (places?.length ?? 0) === 1 ? '' : 's' }}</span>
        </div>
      </template>
      <LiveStreamMap
        :markers="markers"
        height="340px"
        :empty-text="'Add a place with latitude and longitude to see it on the map.'"
      />
    </UCard>

    <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div class="space-y-6">
        <UCard>
          <template #header>
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <UIcon :name="form.id ? 'i-lucide-pencil' : 'i-lucide-plus-circle'" class="size-4 text-muted" />
                <h2 class="font-semibold text-highlighted">{{ form.id ? 'Edit place' : 'New place' }}</h2>
              </div>
              <UButton v-if="form.id" size="xs" variant="ghost" color="neutral" label="Cancel edit" @click="reset" />
            </div>
          </template>
          <form class="grid gap-4 sm:grid-cols-2" @submit.prevent="save">
            <UFormField label="Name" name="name" class="sm:col-span-2">
              <UInput v-model="form.name" class="w-full" required placeholder="Brandenburg Gate" />
            </UFormField>
            <UFormField label="Latitude" name="lat">
              <UInput v-model.number="form.lat" type="number" step="any" min="-90" max="90" class="w-full" required />
            </UFormField>
            <UFormField label="Longitude" name="lng">
              <UInput v-model.number="form.lng" type="number" step="any" min="-180" max="180" class="w-full" required />
            </UFormField>
            <UFormField label="Date" name="date">
              <UInput v-model="form.date" class="w-full" placeholder="2027-01-02" />
            </UFormField>
            <UFormField label="Picture URL" name="picture">
              <UInput v-model="form.picture" class="w-full" placeholder="https://…" />
            </UFormField>
            <UFormField label="Text" name="text" class="sm:col-span-2">
              <UTextarea v-model="form.text" :rows="3" class="w-full" placeholder="What happened here?" />
            </UFormField>
            <UFormField label="Planned start (future = planned)" name="startsAt">
              <UInput v-model="form.startsAt" type="datetime-local" class="w-full" />
            </UFormField>
            <UFormField label="Tags (comma-separated)" name="tags">
              <UInput v-model="form.tags" class="w-full" placeholder="food, sunset, family" />
            </UFormField>
            <div class="flex items-center justify-between rounded-xl border border-default p-3">
              <div>
                <p class="text-sm font-medium text-highlighted">Verified</p>
                <p class="text-xs text-muted">Mark this place as checked.</p>
              </div>
              <USwitch v-model="form.verified" />
            </div>
            <div class="flex items-center justify-between rounded-xl border border-default p-3">
              <div>
                <p class="text-sm font-medium text-highlighted">Public</p>
                <p class="text-xs text-muted">Visible on your public travel map.</p>
              </div>
              <USwitch v-model="form.isPublic" />
            </div>
            <div class="flex items-center gap-2 sm:col-span-2">
              <UButton type="submit" icon="i-lucide-save" :loading="saving">{{ form.id ? 'Update place' : 'Create place' }}</UButton>
              <UButton v-if="form.id" variant="ghost" color="neutral" @click="reset">Cancel</UButton>
            </div>
          </form>
        </UCard>

        <UCard>
          <template #header>
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <UIcon name="i-lucide-list" class="size-4 text-muted" />
                <h2 class="font-semibold text-highlighted">All places</h2>
              </div>
              <UBadge color="neutral" variant="subtle" size="sm">{{ places?.length ?? 0 }}</UBadge>
            </div>
          </template>
          <div v-if="pending && !places?.length" class="flex items-center gap-2 text-sm text-muted">
            <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" /> Loading places…
          </div>
          <ul v-else class="space-y-2">
            <li
              v-for="place in places ?? []"
              :key="place.id"
              class="flex flex-wrap items-center gap-3 rounded-xl border border-default p-3"
            >
              <img
                v-if="place.picture"
                :src="place.picture"
                :alt="place.name"
                class="size-12 rounded-lg object-cover"
                loading="lazy"
              >
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-2">
                  <p class="font-medium text-highlighted">{{ place.name }}</p>
                  <UBadge :color="place.isPublic ? 'success' : 'neutral'" variant="subtle" size="sm">
                    {{ place.isPublic ? 'Public' : 'Draft' }}
                  </UBadge>
                  <UBadge v-if="place.verified" color="info" variant="subtle" size="sm">Verified</UBadge>
                </div>
                <p class="mt-0.5 truncate text-xs text-muted">
                  {{ Number(place.lat).toFixed(4) }}, {{ Number(place.lng).toFixed(4) }}
                  <span v-if="place.date"> · {{ place.date }}</span>
                  <span v-if="place.tags?.length"> · {{ place.tags.join(', ') }}</span>
                </p>
              </div>
              <div class="flex gap-1">
                <UButton size="xs" variant="soft" color="neutral" icon="i-lucide-pencil" @click="edit(place)">
                  Edit
                </UButton>
                <UButton size="xs" variant="soft" :color="place.isPublic ? 'neutral' : 'success'" :icon="place.isPublic ? 'i-lucide-eye-off' : 'i-lucide-eye'" @click="togglePublish(place)">
                  {{ place.isPublic ? 'Unpublish' : 'Publish' }}
                </UButton>
                <UButton size="xs" variant="soft" color="error" icon="i-lucide-trash-2" @click="remove(place.id)">
                  Delete
                </UButton>
              </div>
            </li>
            <li v-if="!places?.length" class="rounded-xl border border-dashed border-default p-6 text-center text-sm text-muted">
              No places yet. Add one with the form to see it on the map.
            </li>
          </ul>
        </UCard>
      </div>

      <aside class="space-y-6">
        <UCard>
          <template #header>
            <div class="flex items-center gap-2">
              <UIcon name="i-lucide-file-up" class="size-4 text-muted" />
              <h2 class="font-semibold text-highlighted">Import KML</h2>
            </div>
          </template>
          <p class="mb-3 text-xs text-muted">Paste a KML document to import its placemarks as places.</p>
          <UTextarea v-model="kml" :rows="8" class="w-full font-mono text-xs" placeholder="<kml>…<Placemark>…" />
          <UButton class="mt-3 w-full" icon="i-lucide-upload" variant="outline" @click="importKml">Import KML</UButton>
        </UCard>

        <UCard>
          <template #header>
            <div class="flex items-center gap-2">
              <UIcon name="i-lucide-compass" class="size-4 text-muted" />
              <h2 class="font-semibold text-highlighted">Livestream pages</h2>
            </div>
          </template>
          <div class="flex flex-col gap-2">
            <UButton class="w-full justify-start" variant="outline" color="neutral" icon="i-lucide-star" :to="localePath(`/app/business/${businessId}/live/fan`)">Fan page</UButton>
            <UButton class="w-full justify-start" variant="outline" color="neutral" icon="i-lucide-monitor" :to="localePath(`/app/business/${businessId}/live/remote`)">Remote monitor</UButton>
            <UButton class="w-full justify-start" variant="outline" color="neutral" icon="i-lucide-layout-dashboard" :to="localePath('/app/live')">Livestream dashboard</UButton>
            <UButton class="w-full justify-start" variant="ghost" color="neutral" icon="i-lucide-radio" to="/livestreamers" target="_blank">Explore streamers</UButton>
          </div>
        </UCard>
      </aside>
    </div>
  </div>
</template>
