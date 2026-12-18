import { defineNuxtConfig } from 'nuxt/config'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import type { NuxtPage } from 'nuxt/schema'
import { evlogRedact } from "../shared/config/evlog-redact.ts"

const currentDir = dirname(fileURLToPath(import.meta.url))

export default defineNuxtConfig({
  compatibilityDate: '2026-09-07',
  nitroLegacy: true,
  extends: ['@local-monorepo/shared'],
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
    name: 'BaseUI',
  },
  modules: [
    "@nuxt/eslint",
    "@nuxt/image",
    "@nuxt/ui",
    "@nuxt/scripts",
    "@nuxt/test-utils",
    '@nuxtjs/i18n',
    '@vueuse/nuxt',
    '@vueuse/motion/nuxt',
    'evlog/nuxt',
    '@pinia/nuxt'
  ],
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
  components: [
    {
      path: join(currentDir, './app/components/calendar'),
      pathPrefix: false
    },
    {
      path: join(currentDir, './app/components'),
      pathPrefix: true,
      ignore: ['**/calendar/**']
    }
  ],
  css: [
    join(currentDir, './app/assets/css/main.css'),
  ],
  ui: {
    fonts: true,
    colorMode: true,
    content: true,
    mdc: true
  },
  app: {
    rootAttrs: {
      'data-vaul-drawer-wrapper': '',
    }
  },
  hooks: {
    'pages:extend': function (pages) {
      const pagesToRemove: NuxtPage[] = []
      pages.forEach((page) => {
        const pathsToExclude = ['types', 'components', '/api', 'composables', 'utils', '.json']
        if (pathsToExclude.some(excludePath => page.path.includes(excludePath))) {
          pagesToRemove.push(page)
        }
      })
      pagesToRemove.forEach((page: NuxtPage) => {
        pages.splice(pages.indexOf(page), 1)
      })
    }
  },
  evlog: {
    redact: evlogRedact,
    env: {
      service: 'layer-ui',
    },
    include: ['/api/**'],
    exclude: ['/api/_nuxt_icon/**'],
  },

})
