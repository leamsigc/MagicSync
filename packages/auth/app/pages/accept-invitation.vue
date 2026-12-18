<i18n src="./accept-invitation.json"></i18n>

<script lang="ts" setup>
const { t } = useI18n()
const route = useRoute()
const router = useRouter()

const invitationId = computed(() => route.query.id as string)
const status = ref<'checking' | 'accepting' | 'success' | 'error'>('checking')
const errorMsg = ref('')

function isUnauthorized(error: { status?: number } | null | undefined): boolean {
  return error?.status === 401 || error?.status === 403
}

function errorMessageOf(error: { data?: { message?: string }, message?: string } | null | undefined, fallback: string): string {
  return error?.data?.message || error?.message || fallback
}

onMounted(async () => {
  if (!invitationId.value) {
    status.value = 'error'
    errorMsg.value = t('invalidLink')
    return
  }

  const { loggedIn, fetchSession } = UseUser()
  await fetchSession()

  if (!loggedIn.value) {
    status.value = 'error'
    errorMsg.value = 'not_logged_in'
    return
  }

  status.value = 'accepting'

  try {
    await $fetch('/api/auth/organization/accept-invitation', {
      method: 'POST',
      body: { invitationId: invitationId.value }
    })
    status.value = 'success'
    setTimeout(() => router.push('/app/business'), 2000)
  } catch (err: any) {
    if (isUnauthorized(err)) {
      status.value = 'error'
      errorMsg.value = 'not_logged_in'
      return
    }
    status.value = 'error'
    errorMsg.value = errorMessageOf(err, t('genericError'))
  }
})
</script>

<template>
  <div class="min-h-screen grid place-content-center bg-background p-6">
    <UCard class="max-w-md w-full">
      <template #header>
        <div class="text-center">
          <div class="mx-auto w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center mb-3">
            <UIcon name="lucide:user-plus" class="w-5 h-5 text-primary" />
          </div>
          <h1 class="text-xl font-bold">
            {{ status === 'success' ? t('headings.success') : status === 'error' && errorMsg === 'not_logged_in' ? t('headings.signInRequired') : status === 'error' ? t('headings.error') : t('headings.accepting') }}
          </h1>
        </div>
      </template>

      <div class="py-8 text-center">
        <template v-if="status === 'checking' || status === 'accepting'">
          <UIcon name="i-heroicons-arrow-path" class="w-8 h-8 animate-spin text-primary mb-4" />
          <p class="text-muted-foreground">
            {{ status === 'checking' ? t('bodies.checking') : t('bodies.accepting') }}
          </p>
        </template>

        <template v-if="status === 'success'">
          <div class="mx-auto w-12 h-12 rounded-full bg-success/10 flex items-center justify-center mb-3">
            <UIcon name="lucide:check" class="w-6 h-6 text-success" />
          </div>
          <p class="font-medium mb-1">{{ t('success.title') }}</p>
          <p class="text-sm text-muted-foreground">
            {{ t('success.body') }}
          </p>
        </template>

        <template v-if="status === 'error' && errorMsg === 'not_logged_in'">
          <div class="mx-auto w-12 h-12 rounded-full bg-warning/10 flex items-center justify-center mb-3">
            <UIcon name="lucide:log-in" class="w-6 h-6 text-warning" />
          </div>
          <p class="font-medium mb-2">{{ t('signIn.title') }}</p>
          <p class="text-sm text-muted-foreground mb-6">
            {{ t('signIn.body') }}
          </p>
          <div class="flex flex-col gap-3">
            <UButton color="primary" size="lg" @click="router.push(`/login?redirect=/accept-invitation%3Fid%3D${invitationId}`)">
              {{ t('signIn.button') }}
            </UButton>
            <UButton variant="outline" color="neutral" size="lg" @click="router.push(`/register?redirect=/accept-invitation%3Fid%3D${invitationId}`)">
              {{ t('signIn.createAccount') }}
            </UButton>
          </div>
        </template>

        <template v-if="status === 'error' && errorMsg !== 'not_logged_in'">
          <div class="mx-auto w-12 h-12 rounded-full bg-error/10 flex items-center justify-center mb-3">
            <UIcon name="lucide:x" class="w-6 h-6 text-error" />
          </div>
          <p class="font-medium mb-1">{{ t('error.title') }}</p>
          <p class="text-sm text-muted-foreground mb-4">{{ errorMsg }}</p>
          <div class="flex flex-col gap-3">
            <UButton variant="outline" color="neutral" @click="router.push('/login')">{{ t('signIn.button') }}</UButton>
            <UButton variant="ghost" color="neutral" @click="router.push('/')">{{ t('error.goHome') }}</UButton>
          </div>
        </template>
      </div>
    </UCard>
  </div>
</template>
