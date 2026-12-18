import { defineNuxtConfig } from 'nuxt/config'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import { evlogRedact } from "../shared/config/evlog-redact.ts"

const currentDir = dirname(fileURLToPath(import.meta.url))

export default defineNuxtConfig({
  compatibilityDate: '2026-09-07',
  nitroLegacy: true,
  devtools: { enabled: process.env.NODE_ENV !== 'production' && !process.env.CI },
  experimental: {
    nitroAutoImports: true,
    typescriptPlugin: true
  },
  nitro: {
    scanSuffixes: ['test', 'ban', 'unban'],
    experimental: {
      openAPI: true,
      tasks: true,
    },
    scheduledTasks: {
      '*/15 * * * *': ['social:post', 'stats:collect', 'repost:process', 'autoreply:process'],
      '0 */6 * * *': ['token:health'],
      '30 3 * * *': ['tokens:encrypt'],
      '0 7 * * *': ['notifications:digest'],
      '0 8 * * *': ['agent:morning-heartbeat'],
    }
  },
  $meta: {
    name: 'BaseScheduler',
  },
  runtimeConfig: {
    APP_URL: process.env.NUXT_APP_URL,
    googleGenerativeAiApiKey: process.env.NUXT_GOOGLE_GENERATIVE_AI_API_KEY,
  },
  extends: ['@local-monorepo/db', '@local-monorepo/ui', '@local-monorepo/auth'],
  modules: ['@nuxtjs/i18n', 'evlog/nuxt'],
  i18n: {
    vueI18n: join(currentDir, './translations/i18n.config.ts'),
    baseUrl: process.env.NUXT_APP_URL,
    locales: [
      { code: 'en', language: 'en-US', name: 'English' },
      { code: 'es', language: 'es-ES', name: 'Español' },
      { code: 'de', language: 'de-DE', name: 'Deutsch' },
      { code: 'fr', language: 'fr-FR', name: 'Français' }
    ],
    defaultLocale: 'en',
  },
  evlog: {
    redact: evlogRedact,
    env: {
      service: 'layer-scheduler',
    },
    include: ['/api/**'],
    exclude: ['/api/_nuxt_icon/**'],
  },
})
