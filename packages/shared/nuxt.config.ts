import { defineNuxtConfig } from 'nuxt/config'

export default defineNuxtConfig({
  compatibilityDate: '2026-09-07',
  nitroLegacy: true,
  experimental: {
    nitroAutoImports: true,
    typescriptPlugin: true
  },
  $meta: {
    name: 'BaseShared',
  },
  devtools: { enabled: process.env.NODE_ENV !== 'production' && !process.env.CI },
  modules: ['@pinia/nuxt', 'evlog/nuxt'],
})
