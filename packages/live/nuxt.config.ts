import { defineNuxtConfig } from 'nuxt/config'

// MagicSync Live integration layer.
//
// Owns the cloud side of a live production: live sessions, platform live-video
// creation, ingest destinations, the unified chat relay (SSE), the OBS chat
// overlay and the overlay tokens. Authentication is the existing Better Auth
// session plus the `x-api-key` keys used by the CLI.
export default defineNuxtConfig({
  compatibilityDate: '2026-09-07',
  devtools: { enabled: process.env.NODE_ENV !== 'production' && !process.env.CI },
  experimental: {
    viteEnvironmentApi: true,
    typescriptPlugin: true
  },
  future: {
    compatibilityVersion: 5
  },
  nitro: {
    experimental: {
      openAPI: true,
      websocket: true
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
