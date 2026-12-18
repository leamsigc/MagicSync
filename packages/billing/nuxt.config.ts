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
    }
  },
  $meta: {
    name: 'BaseBilling',
  },
  runtimeConfig: {
    public: {
      billingEnforce: process.env.BILLING_ENFORCE_ACCESS === 'true',
    },
  },
  extends: ['@local-monorepo/db', '@local-monorepo/ui', '@local-monorepo/auth',],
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
      service: 'layer-billing',
    },
    include: ['/api/**'],
    exclude: ['/api/_nuxt_icon/**'],
  },
})
