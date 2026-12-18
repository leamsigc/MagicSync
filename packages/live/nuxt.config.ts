import { defineNuxtConfig } from 'nuxt/config'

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
      openAPI: true
    }
  },
  $meta: {
    name: 'BaseLive'
  },
  extends: [
    '@local-monorepo/db',
    '@local-monorepo/auth',
    '@local-monorepo/connect'
  ]
})
