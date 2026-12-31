<script setup lang="ts">
/**
 * Browser connect picker: `/app/connect-live?state=<app-generated hex>`.
 *
 * The MagicSync Live app opens this page with a 32-byte random `state` in
 * the query string. The signed-in user picks a business, this page calls
 * `POST /api/v1/live/connect` (session-authenticated), and the browser is
 * sent back to the app via `magicsync://connect?handoff=<id>&state=<state>`.
 * The API key is never shown here, never put in a URL, and never logged —
 * the app redeems the one-time handoff itself.
 */
interface BusinessOption {
  id: string
  name: string
  role?: string
}

const route = useRoute()

const state = computed(() => typeof route.query.state === 'string' ? route.query.state : '')

const { data, pending, error } = await useFetch<{ data?: BusinessOption[] }>('/api/v1/business', {
  key: 'connect-live-businesses',
  server: false
})

const businesses = computed<BusinessOption[]>(() => {
  const list = data.value?.data ?? []
  // Connecting requires business ownership; hide member-only businesses
  // when the list reports a role, keep entries without one.
  return list.filter(business => business.role === undefined || business.role === 'owner')
})

const selectedBusinessId = ref('')
const connecting = ref(false)
const connectError = ref('')
const returning = ref(false)

async function connect() {
  connectError.value = ''
  if (!selectedBusinessId.value) {
    connectError.value = 'Pick a business first.'
    return
  }
  if (!state.value) {
    connectError.value = 'Missing state — open this page from MagicSync Live.'
    return
  }
  connecting.value = true
  try {
    const handoff = await $fetch<{ handoffId: string }>('/api/v1/live/connect', {
      method: 'POST',
      body: { businessId: selectedBusinessId.value, state: state.value }
    })
    returning.value = true
    window.location.href = `magicsync://connect?handoff=${encodeURIComponent(handoff.handoffId)}&state=${encodeURIComponent(state.value)}`
  } catch (err: unknown) {
    connectError.value = err instanceof Error ? err.message : 'Could not connect. Try again.'
    connecting.value = false
  }
}
</script>

<template>
  <main class="mx-auto max-w-3xl px-4 py-10">
    <h1 class="text-2xl font-bold">Connect MagicSync Live</h1>
    <p class="mt-2 text-sm">
      Pick the business to connect. You will be sent back to the MagicSync Live app
      to finish — no key is shown on this page.
    </p>

    <div v-if="!state" class="mt-6 rounded border px-3 py-2 text-sm">
      Missing state — open this page from MagicSync Live.
    </div>

    <div v-else-if="pending" class="mt-6 text-sm">Loading your businesses…</div>

    <div v-else-if="error" class="mt-6 rounded border px-3 py-2 text-sm">
      Could not load your businesses. You may need to sign in first.
      <NuxtLink class="underline" to="/login">Sign in</NuxtLink>
    </div>

    <div v-else-if="businesses.length === 0" class="mt-6 text-sm">
      No businesses found for this account.
    </div>

    <form v-else class="mt-6 space-y-4" @submit.prevent="connect()">
      <fieldset>
        <legend class="text-sm font-semibold">Business</legend>
        <label
          v-for="business in businesses"
          :key="business.id"
          class="mt-2 flex items-center gap-2 rounded border px-3 py-2"
        >
          <input v-model="selectedBusinessId" type="radio" :value="business.id" name="businessId">
          {{ business.name }}
        </label>
      </fieldset>

      <p v-if="connectError" class="text-sm" role="alert">{{ connectError }}</p>
      <p v-if="returning" class="text-sm">Returning to MagicSync Live…</p>

      <button
        type="submit"
        class="rounded border px-3 py-1"
        :disabled="connecting || returning || !selectedBusinessId"
      >
        {{ connecting ? 'Connecting…' : 'Connect' }}
      </button>
    </form>
  </main>
</template>
