<script setup lang="ts">
/**
 * Cloud remote monitor: `/app/business/[id]/live/remote`.
 *
 * Device picker, SSE preview/state, state tiles, Producer/Viewer controls,
 * saved layouts and streamer-key management. The app dials out to
 * `WS /api/v1/live/remote/app?key=…` with a challenge/salt handshake.
 */
interface RemoteDevice {
  deviceId: string
  lastSeenAt: string
}

interface RemoteKey {
  id: string
  deviceId: string
  revokedAt?: string | null
  createdAt?: string
}

const route = useRoute()
const localePath = useLocalePath()
const businessId = computed(() => String(route.params.id ?? ''))

const { data: devices } = await useFetch<RemoteDevice[]>('/api/v1/live/remote/devices', {
  key: `remote-devices-${businessId.value}`,
  server: false,
  query: { businessId: businessId.value },
})

const { data: keys, refresh: refreshKeys } = await useFetch<RemoteKey[]>('/api/v1/live/remote/keys', {
  key: `remote-keys-${businessId.value}`,
  server: false,
  query: { businessId: businessId.value },
})

const deviceId = ref('')
const role = ref<'producer' | 'viewer'>('producer')
const op = ref('state.get')
const opData = ref('{}')
const result = ref('')
const preview = ref('')
const state = ref<Record<string, unknown>>({})
const newDeviceId = ref('')
const createdKey = ref('')
const layoutNotice = ref('')
const eventsConnected = ref(false)

const actions = [
  { name: 'state.get', readOnly: true },
  { name: 'preview.request', readOnly: true },
  { name: 'team.list', readOnly: true },
  { name: 'session.start', readOnly: false },
  { name: 'session.end', readOnly: false },
  { name: 'score.adjust', readOnly: false },
  { name: 'clock.start', readOnly: false },
  { name: 'clock.pause', readOnly: false },
  { name: 'camera.set', readOnly: false },
  { name: 'graphics.overlay.show', readOnly: false },
  { name: 'graphics.overlay.clear', readOnly: false },
]

let source: EventSource | null = null
function connectEvents() {
  source?.close()
  eventsConnected.value = false
  if (!deviceId.value) return
  source = new EventSource(`/api/v1/live/remote/${businessId.value}/${deviceId.value}/events`)
  source.onopen = () => { eventsConnected.value = true }
  source.onerror = () => { eventsConnected.value = false }
  source.onmessage = (event) => {
    try {
      const payload = JSON.parse(event.data) as Record<string, unknown>
      if (payload.kind === 'preview' && typeof payload.jpeg === 'string') preview.value = payload.jpeg
      if (payload.kind === 'state' && payload.data && typeof payload.data === 'object') state.value = payload.data as Record<string, unknown>
    } catch { /* ignore non-JSON keep-alives */ }
  }
}

async function sendControl() {
  result.value = ''
  if (!deviceId.value) {
    result.value = 'Pick a connected device first.'
    return
  }
  try {
    const response = await $fetch(`/api/v1/live/remote/${businessId.value}/${deviceId.value}/control`, {
      method: 'POST',
      body: { op: op.value, role: role.value, data: JSON.parse(opData.value || '{}') },
    })
    result.value = JSON.stringify(response, null, 2)
  } catch (err: unknown) {
    result.value = err instanceof Error ? err.message : 'Control failed'
  }
}

async function createKey() {
  if (!newDeviceId.value.trim()) {
    layoutNotice.value = 'Enter a device ID first.'
    return
  }
  const created = await $fetch('/api/v1/live/remote/keys', {
    method: 'POST',
    body: { businessId: businessId.value, deviceId: newDeviceId.value.trim() },
  }) as { key: string }
  createdKey.value = created.key
  newDeviceId.value = ''
  await refreshKeys()
}

async function revokeKey(id: string) {
  await $fetch(`/api/v1/live/remote/keys/${id}`, { method: 'DELETE' })
  await refreshKeys()
}

async function saveLayout() {
  await $fetch('/api/v1/live/remote/layout', {
    method: 'PUT',
    body: { businessId: businessId.value, layout: { deviceId: deviceId.value, role: role.value, op: op.value } },
  })
  layoutNotice.value = 'Layout saved.'
}

async function copyKey() {
  if (!createdKey.value) return
  try {
    await navigator.clipboard.writeText(createdKey.value)
    layoutNotice.value = 'Key copied to clipboard.'
  } catch {
    layoutNotice.value = 'Could not copy — select the key and copy it manually.'
  }
}

const selectedDevice = computed(() => (devices.value ?? []).find(device => device.deviceId === deviceId.value) ?? null)
const previewSrc = computed(() => {
  if (!preview.value) return ''
  return preview.value.startsWith('data:') ? preview.value : `data:image/jpeg;base64,${preview.value}`
})
const stateEntries = computed(() => Object.entries(state.value))

onUnmounted(() => source?.close())
</script>

<template>
  <div class="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 lg:px-8">
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold text-highlighted">Remote monitor</h1>
        <p class="mt-1 max-w-2xl text-sm text-muted">
          Watch and control your production devices from the cloud. Pick a device for live preview and state, send Producer controls and manage streamer keys.
        </p>
      </div>
      <div class="flex flex-wrap gap-2">
        <UButton :to="localePath(`/app/business/${businessId}/live/fan`)" variant="outline" color="neutral" icon="i-lucide-star" label="Fan page" />
        <UButton :to="localePath(`/app/business/${businessId}/live/places`)" variant="outline" color="neutral" icon="i-lucide-map-pin" label="Places" />
        <UButton :to="localePath('/app/live')" variant="ghost" color="neutral" icon="i-lucide-layout-dashboard" label="Livestream hub" />
      </div>
    </div>

    <UCard>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <UIcon name="i-lucide-monitor-smartphone" class="size-4 text-muted" />
            <h2 class="font-semibold text-highlighted">Monitor</h2>
          </div>
          <UBadge :color="eventsConnected ? 'success' : 'neutral'" variant="subtle" size="sm">
            {{ eventsConnected ? 'Live event stream connected' : 'No live event stream' }}
          </UBadge>
        </div>
      </template>
      <div class="grid gap-4 sm:grid-cols-2">
        <UFormField label="Device" name="device">
          <select v-model="deviceId" class="h-9 w-full rounded-lg border border-default bg-elevated px-3 text-sm text-highlighted" @change="connectEvents()">
            <option value="">Pick a connected device</option>
            <option v-for="device in devices ?? []" :key="device.deviceId" :value="device.deviceId">
              {{ device.deviceId }} (last seen {{ new Date(device.lastSeenAt).toLocaleTimeString() }})
            </option>
          </select>
        </UFormField>
        <UFormField label="Role" name="role">
          <select v-model="role" class="h-9 w-full rounded-lg border border-default bg-elevated px-3 text-sm text-highlighted">
            <option value="producer">Producer (control)</option>
            <option value="viewer">Viewer (read-only)</option>
          </select>
        </UFormField>
      </div>
      <div class="mt-4 flex flex-wrap items-center gap-2">
        <UButton size="sm" icon="i-lucide-save" variant="outline" @click="saveLayout()">Save layout</UButton>
        <span v-if="layoutNotice" class="text-xs text-muted">{{ layoutNotice }}</span>
        <span v-if="selectedDevice" class="ml-auto text-xs text-muted">Selected: {{ selectedDevice.deviceId }}</span>
      </div>
    </UCard>

    <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <UCard>
        <template #header>
          <div class="flex items-center gap-2">
            <UIcon name="i-lucide-video" class="size-4 text-muted" />
            <h2 class="font-semibold text-highlighted">Live preview</h2>
          </div>
        </template>
        <div v-if="previewSrc" class="overflow-hidden rounded-xl border border-default bg-black">
          <img :src="previewSrc" class="aspect-video w-full object-contain" alt="Device preview">
        </div>
        <div v-else class="flex aspect-video w-full flex-col items-center justify-center rounded-xl border border-dashed border-default bg-muted/30 text-center">
          <UIcon name="i-lucide-camera-off" class="size-8 text-muted" />
          <p class="mt-2 text-sm font-medium text-highlighted">No preview yet</p>
          <p class="mt-1 max-w-xs text-xs text-muted">Pick a connected device to receive preview frames and state.</p>
        </div>
      </UCard>

      <UCard>
        <template #header>
          <div class="flex items-center gap-2">
            <UIcon name="i-lucide-activity" class="size-4 text-muted" />
            <h2 class="font-semibold text-highlighted">State</h2>
          </div>
        </template>
        <div v-if="stateEntries.length" class="space-y-2">
          <div v-for="[key, value] in stateEntries" :key="key" class="rounded-lg border border-default px-3 py-2">
            <p class="text-[11px] uppercase tracking-wide text-muted">{{ key }}</p>
            <p class="truncate text-sm font-medium text-highlighted">
              {{ typeof value === 'object' ? JSON.stringify(value) : String(value) }}
            </p>
          </div>
        </div>
        <pre v-else class="max-h-72 overflow-auto rounded-lg border border-default bg-muted/30 p-3 text-xs text-muted">{{ JSON.stringify(state, null, 2) }}</pre>
      </UCard>
    </div>

    <UCard>
      <template #header>
        <div class="flex items-center gap-2">
          <UIcon name="i-lucide-sliders-horizontal" class="size-4 text-muted" />
          <h2 class="font-semibold text-highlighted">Controls</h2>
        </div>
      </template>
      <div class="grid gap-4 sm:grid-cols-2">
        <UFormField label="Action" name="op">
          <select v-model="op" class="h-9 w-full rounded-lg border border-default bg-elevated px-3 text-sm text-highlighted">
            <option v-for="action in actions" :key="action.name" :value="action.name">
              {{ action.name }}{{ action.readOnly ? ' (read-only)' : '' }}
            </option>
          </select>
        </UFormField>
        <UFormField label="Role for this command" name="commandRole">
          <select v-model="role" class="h-9 w-full rounded-lg border border-default bg-elevated px-3 text-sm text-highlighted">
            <option value="producer">Producer</option>
            <option value="viewer">Viewer (read-only)</option>
          </select>
        </UFormField>
        <UFormField label="Data (JSON)" name="opData" class="sm:col-span-2">
          <UTextarea v-model="opData" :rows="3" class="w-full font-mono text-xs" placeholder="{}" />
        </UFormField>
      </div>
      <div class="mt-4 flex items-center gap-3">
        <UButton icon="i-lucide-send" :disabled="!deviceId" @click="sendControl()">Send control</UButton>
        <span v-if="!deviceId" class="text-xs text-muted">Pick a device above to enable controls.</span>
      </div>
      <pre v-if="result" class="mt-4 max-h-60 overflow-auto rounded-lg border border-default bg-muted/30 p-3 text-xs text-highlighted">{{ result }}</pre>
    </UCard>

    <UCard>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <UIcon name="i-lucide-key-round" class="size-4 text-muted" />
            <h2 class="font-semibold text-highlighted">Streamer keys</h2>
          </div>
          <UBadge color="neutral" variant="subtle" size="sm">{{ keys?.length ?? 0 }} keys</UBadge>
        </div>
      </template>
      <p class="mb-3 text-xs text-muted">
        The app dials out with a streamer key using the challenge/salt handshake. New keys are shown once — store them safely.
      </p>
      <div class="flex flex-wrap gap-2">
        <UInput v-model="newDeviceId" class="min-w-[220px] flex-1" placeholder="Device ID" />
        <UButton icon="i-lucide-plus" @click="createKey()">Create key</UButton>
      </div>
      <UAlert v-if="createdKey" class="mt-4" color="warning" variant="soft" icon="i-lucide-key-round" title="New streamer key (shown once)">
        <template #description>
          <div class="mt-1 flex flex-wrap items-center gap-2">
            <code class="break-all rounded bg-default px-2 py-1 text-xs text-highlighted">{{ createdKey }}</code>
            <UButton size="xs" variant="outline" color="neutral" icon="i-lucide-copy" @click="copyKey()">Copy</UButton>
          </div>
        </template>
      </UAlert>
      <ul class="mt-4 space-y-2">
        <li
          v-for="key in keys ?? []"
          :key="key.id"
          class="flex flex-wrap items-center gap-3 rounded-xl border border-default p-3"
        >
          <div class="min-w-0 flex-1">
            <p class="truncate font-mono text-sm text-highlighted">{{ key.deviceId }}</p>
            <p class="text-xs text-muted">{{ key.revokedAt ? 'Revoked' : 'Active' }}</p>
          </div>
          <UBadge :color="key.revokedAt ? 'neutral' : 'success'" variant="subtle" size="sm">
            {{ key.revokedAt ? 'Revoked' : 'Active' }}
          </UBadge>
          <UButton v-if="!key.revokedAt" size="xs" variant="soft" color="error" icon="i-lucide-ban" @click="revokeKey(key.id)">
            Revoke
          </UButton>
        </li>
        <li v-if="!keys?.length" class="rounded-xl border border-dashed border-default p-6 text-center text-sm text-muted">
          No streamer keys yet. Create one above to connect a device.
        </li>
      </ul>
    </UCard>
  </div>
</template>
