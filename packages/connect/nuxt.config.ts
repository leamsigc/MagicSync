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
  runtimeConfig: {
    BASE_URL: process.env.NUXT_BASE_URL,
  },
  $meta: {
    name: 'BaseConnect',
  },
  // `server/api/v1/business/[id]/playbook/refine.post.ts` imports
  // `#layers/BaseAgent` for `runCapability('playbook.refine')`. Without
  // `@local-monorepo/agent` in `extends` those specifiers resolve only under
  // the site composition root, and every connect route 500s in this playground.
  extends: ['@local-monorepo/db', '@local-monorepo/ui', '@local-monorepo/auth', '@local-monorepo/agent'],
  modules: ['@nuxtjs/i18n', 'evlog/nuxt', '@comark/nuxt'],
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
      service: 'layer-connect',
    },
    include: ['/api/**'],
    exclude: ['/api/_nuxt_icon/**'],
  },
})
