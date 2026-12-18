import { defineNuxtConfig } from 'nuxt/config'

export default defineNuxtConfig({
  compatibilityDate: '2026-09-07',
  nitroLegacy: true,
  extends: ['@local-monorepo/shared'],
  experimental: {
    nitroAutoImports: true,
    typescriptPlugin: true
  },
  $meta: {
    name: 'BaseDB',
  },
  modules: ['evlog/nuxt'],
  devtools: { enabled: process.env.NODE_ENV !== 'production' && !process.env.CI },
  nitro: {
    scanSuffixes: ['test', 'ban', 'unban'],
    experimental: {
      openAPI: true,
    }
  },

})
