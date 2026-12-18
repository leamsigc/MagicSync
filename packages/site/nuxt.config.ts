import { defineNuxtConfig } from 'nuxt/config'
import { useNuxt } from 'nuxt/kit'
import { readdirSync, statSync, existsSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import { evlogRedact } from "../shared/config/evlog-redact.ts"

const currentDir = dirname(fileURLToPath(import.meta.url))

function collectBlogSlugs(dir: string, base = ''): string[] {
  const slugs: string[] = []
  if (!existsSync(dir)) return slugs
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (!statSync(full).isDirectory()) continue
    if (existsSync(join(full, 'index.md'))) {
      slugs.push(base ? `${base}/${entry}` : entry)
    }
    else {
      slugs.push(...collectBlogSlugs(full, base ? `${base}/${entry}` : entry))
    }
  }
  return slugs
}

const blogSlugs = collectBlogSlugs(join(currentDir, '../content/content/en/blogs'))
const blogRootRedirects = Object.fromEntries(
  blogSlugs.map(slug => [`/${slug}`, { redirect: { to: `/blogs/${slug}`, status: 301 } }])
)

export default defineNuxtConfig({
  compatibilityDate: '2026-09-07',
  nitroLegacy: true,
  routeRules: {
    // nuxt-ai-ready v3 (bundled by @nuxtjs/seo v6) negotiates Markdown on the
    // `Accept` header. A cached SWR response keyed without `accept` skips that
    // negotiation (the module warns). Existing swr options are preserved.
    "/": { swr: 1200, cache: { varies: ['accept'] } },
    "/blog": { swr: true, cache: { varies: ['accept'] } },
    "/blog/**": { swr: 1200, cache: { varies: ['accept'] } },
    "/app/**": { swr: false, robots: false, prerender: false },
    '/**': {
      headers: {
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
        'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
        'Content-Security-Policy': [
          "default-src 'self'",
          "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
          "style-src 'self' 'unsafe-inline' https:",
          "img-src 'self' data: blob: https:",
          "media-src 'self' blob: https:",
          "font-src 'self' data: https:",
          `connect-src 'self' https: wss:${process.env.NODE_ENV === 'production' ? '' : ' ws:'}`,
          "frame-src 'self' https:",
          "worker-src 'self' blob:",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
          "frame-ancestors 'none'",
        ].join('; '),
      },
    },
    '/api/v1/**': {
      cors: false
    },
    '/app/tools/**': {
      headers: {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'credentialless',
      },
    },
    '/home': { redirect: { to: '/', status: 301 } },
    ...blogRootRedirects,
    '/ui-preview/**': { robots: false },
    '/es/ui-preview/**': { robots: false },
    '/de/ui-preview/**': { robots: false },
    '/fr/ui-preview/**': { robots: false },
    '/twitter-mock': { robots: false },
    '/es/twitter-mock': { robots: false },
    '/de/twitter-mock': { robots: false },
    '/fr/twitter-mock': { robots: false },
    '/_scripts': { robots: false },
  },
  experimental: {
    typescriptPlugin: true,
    nitroAutoImports: true,
    viewTransition: true
  },
  sourcemap: {
    server: process.env.NUXT_SOURCEMAP === '1',
    client: process.env.NUXT_SOURCEMAP === '1',
  },
  devtools: { enabled: process.env.NODE_ENV !== 'production' && !process.env.CI },
  colorMode: {
    preference: 'light',
    fallback: 'light',
    classSuffix: ''
  },

  nitro: {
    scanSuffixes: ['test', 'ban', 'unban'],
    serverOptions: {
      timeout: 300000,
    },
    // Nitro v3 replaced Nitro v2 `externals.inline` with `noExternals`.
    // unhead must stay bundled, never external: the external trace can prune
    // .output/server/node_modules/unhead/dist down to minify.mjs only, so the
    // runtime `unhead/server|utils|plugins` imports in
    // nitro.mjs/entry.mjs/renderer/og-image crash boot with
    // ERR_MODULE_NOT_FOUND unhead/dist/server.mjs.
    noExternals: ['unhead', 'twitter-api-v2'],
    // sharp is imported by server plugins/services (image resizing, carousel
    // publishing, Nuxt Image) but Nitro's tracer leaves it as a bare external
    // without copying the package. Include it explicitly so `.output/server`
    // is self-contained in the runtime image (no workspace node_modules).
    traceDeps: ['sharp'],
    experimental: {
      openAPI: true,
      tasks: true,
      // REQUIRED for useEvent() inside MCP tool handlers (@nuxtjs/mcp-toolkit)
      asyncContext: true,
    },
  },
  // Cross-origin isolation scoped to the on-device WASM-using tools.
  //  Why COOP/COEP: ONNX Runtime Web's JSEP execution provider needs
  //  SharedArrayBuffer, which browsers only expose to pages that are
  //  `crossOriginIsolated` (i.e. send these headers).
  //  Why `credentialless` (not `require-corp`): the app loads cross-origin
  //  resources (Google Fonts, Pexels images, Umami analytics) without
  //  explicit CORP headers. `require-corp` would block them; `credentialless`
  //  unlocks SAB while tolerating no-CORS cross-origin subresources.
  //  Why /app/tools: covers the TTS tool today and any future in-browser
  //  WASM-based tools (image generators, audio editors) without further edits.
  runtimeConfig: {
    APP_URL: process.env.NUXT_APP_URL,
    BASE_URL: process.env.NUXT_APP_URL,
    TURSO_DATABASE_URL: process.env.NUXT_TURSO_DATABASE_URL,
    TURSO_AUTH_TOKEN: process.env.NUXT_TURSO_AUTH_TOKEN,
    BETTER_AUTH_SECRET: process.env.NUXT_BETTER_AUTH_SECRET,
    BETTER_AUTH_URL: process.env.NUXT_BETTER_AUTH_URL,
    MAILGUN_API_KEY: process.env.NUXT_MAILGUN_API_KEY,
    MAILGUN_DOMAIN: process.env.NUXT_MAILGUN_DOMAIN,
    MAIL_FROM_EMAIL: process.env.NUXT_MAIL_FROM_EMAIL,
    FILE_STORAGE_MOUNT: process.env.NUXT_FILE_STORAGE_MOUNT,
    OPENAI_API_KEY: process.env.NUXT_OPENAI_API_KEY,
    PEXELS_API_KEY: process.env.NUXT_PEXELS_API_KEY,
    googleGenerativeAiApiKey: process.env.NUXT_GOOGLE_GENERATIVE_AI_API_KEY,
    GOOGLE_CLIENT_ID: process.env.NUXT_GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.NUXT_GOOGLE_CLIENT_SECRET,
    FACEBOOK_CLIENT_ID: process.env.NUXT_FACEBOOK_CLIENT_ID,
    FACEBOOK_CLIENT_SECRET: process.env.NUXT_FACEBOOK_CLIENT_SECRET,
    FACEBOOK_CONFIG_ID: process.env.NUXT_FACEBOOK_CONFIG_ID,
    TIKTOK_CLIENT_ID: process.env.NUXT_TIKTOK_CLIENT_ID,
    TIKTOK_CLIENT_SECRET: process.env.NUXT_TIKTOK_CLIENT_SECRET,
    TWITTER_CLIENT_ID: process.env.NUXT_TWITTER_CLIENT_ID,
    TWITTER_CLIENT_SECRET: process.env.NUXT_TWITTER_CLIENT_SECRET,
    LINKEDIN_CLIENT_ID: process.env.NUXT_LINKEDIN_CLIENT_ID,
    LINKEDIN_CLIENT_SECRET: process.env.NUXT_LINKEDIN_CLIENT_SECRET,
    GITHUB_CLIENT_ID: process.env.NUXT_GITHUB_CLIENT_ID,
    GITHUB_CLIENT_SECRET: process.env.NUXT_GITHUB_CLIENT_SECRET,
    DISCORD_CLIENT_ID: process.env.NUXT_DISCORD_CLIENT_ID,
    DISCORD_CLIENT_SECRET: process.env.NUXT_DISCORD_CLIENT_SECRET,
    REDDIT_CLIENT_ID: process.env.NUXT_REDDIT_CLIENT_ID,
    REDDIT_CLIENT_SECRET: process.env.NUXT_REDDIT_CLIENT_SECRET,
    DRIBBBLE_CLIENT_ID: process.env.NUXT_DRIBBBLE_CLIENT_ID,
    DRIBBBLE_CLIENT_SECRET: process.env.NUXT_DRIBBBLE_CLIENT_SECRET,
    YOUTUBE_CLIENT_ID: process.env.NUXT_YOUTUBE_CLIENT_ID,
    YOUTUBE_CLIENT_SECRET: process.env.NUXT_YOUTUBE_CLIENT_SECRET,
    THREADS_CLIENT_ID: process.env.NUXT_THREADS_CLIENT_ID,
    THREADS_CLIENT_SECRET: process.env.NUXT_THREADS_CLIENT_SECRET,
    INSTAGRAM_CLIENT_ID: process.env.NUXT_INSTAGRAM_CLIENT_ID,
    INSTAGRAM_CLIENT_SECRET: process.env.NUXT_INSTAGRAM_CLIENT_SECRET,
    WORDPRESS_CLIENT_ID: process.env.NUXT_WORDPRESS_CLIENT_ID,
    WORDPRESS_CLIENT_SECRET: process.env.NUXT_WORDPRESS_CLIENT_SECRET,
  },

  extends: [
    '@local-monorepo/ui',
    '@local-monorepo/db',
    '@local-monorepo/auth',
    '@local-monorepo/email',
    '@local-monorepo/assets',
    '@local-monorepo/content',
    '@local-monorepo/tools',
    '@local-monorepo/scheduler',
    '@local-monorepo/connect',
    '@local-monorepo/live',
    '@local-monorepo/templates',
    '@local-monorepo/bulk-scheduler',
    '@local-monorepo/ai-tools',
    '@local-monorepo/agent',
    '@local-monorepo/billing',
  ],

  alias: {
    '#site': currentDir,
  },

  modules: ['@nuxtjs/seo', '@nuxtjs/i18n', '@nuxt/hints', 'nuxt-umami', 'evlog/nuxt', '@comark/nuxt', '@nuxtjs/mcp-toolkit'],
  mcp: {
    name: 'MagicSync MCP',
    route: '/mcp',
  },
  i18n: {
    vueI18n: join(currentDir, './translations/i18n.config.ts'),
    baseUrl: process.env.NUXT_APP_URL || process.env.NUXT_BASE_URL || process.env.APP_URL || 'https://magicsync.dev',
    locales: [
      { code: 'en', language: 'en-US', name: 'English' },
      { code: 'es', language: 'es-ES', name: 'Español' },
      { code: 'de', language: 'de-DE', name: 'Deutsch' },
      { code: 'fr', language: 'fr-FR', name: 'Français' }
    ],
    defaultLocale: 'en',
    strategy: 'prefix_except_default',
  },
  site: {
    url: "https://magicsync.dev",
    name: "MagicSync - Social Media Management Made Easy"
  },
  sitemap: {
    exclude: [
      '/app/**',
      '/ui-preview/**',
      '/twitter-mock',
      '/_scripts',
      '/home',
    ],
  },
  robots: {
    disallow: [
      '/app/**',
    ]
  },
  ogImage: {
  },
  aiReady: {
    database: false,
  },
  skewProtection: false,
  seoUtils: {
    automaticTwitterTags: false,
  },
  umami: {
    id: '55b75e65-727f-44ae-9f58-c2d67c2f3b4b',
    host: 'https://umami.giessen.dev',
    autoTrack: true,
    ignoreLocalhost: true
  },
  evlog: {
    redact: evlogRedact,
    env: {
      service: 'layer-site',
    },
    include: ['/api/**'],
    exclude: ['/api/_nuxt_icon/**'],
  },
  vite: {
    // i18n 10.6.0 imports the Nuxt-only `#components` alias from its own
    // runtime. Vite 8 pre-bundle scan resolves `#` against the owning
    // package, which maps no `#components`, so dev boot dies in dep-scan.
    // Excluding it keeps it on the transform pipeline where the alias works.
    optimizeDeps: {
      exclude: ['@nuxtjs/i18n'],
    },
    // papaparse must stay out of the SSR bundle: it builds a Web-Worker from
    // a stringified function and Vite's SSR transform rewrites `typeof window`
    // inside that string, emitting unparseable JS that kills the build at
    // Nitro prerender (`RollupError: Expected ',', got 'undefined'`). Kept as
    // a runtime import instead (bulk-scheduler csvParser, used client-side by
    // csv-import/generate pages and server-side by csv-import.post.ts).
    ssr: {
      // @nuxtjs/mdc pushes 'yaml' into build.transpile, which makes Vite's
      // SSR environment inline it. yaml's package exports resolve to its CJS
      // dist under the Node condition, and Vite 8's module runner cannot
      // evaluate CJS (`require is not defined`). Keep it external in dev SSR
      // (native import() handles the CJS interop) while Nitro still bundles
      // it via nitro.noExternals for production.
      // dayjs is also CJS-only: without external it is inlined as raw CJS,
      // whose module namespace has no default export, so every SSR component
      // doing `import dayjs from 'dayjs'` crashes with "default is not a function".
      external: ['papaparse', 'yaml', 'dayjs'],
    },
    server: {
      headers: {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'credentialless',
      },
    },
    build: {
      rollupOptions: {
        external: [
          "sharp"
        ]
      }
    }
  },
  hooks: {
    // @nuxtjs/mdc pushes `yaml` into build.transpile. Nuxt 5's Vite SSR
    // environment treats build.transpile as resolve.noExternal, so dev SSR
    // evaluates yaml's CJS entry through the ESM module runner and fails
    // with `require is not defined`. Keep yaml external instead — Node
    // handles the CJS interop natively.
    'modules:done': () => {
      const nuxtApp = useNuxt()
      nuxtApp.options.build.transpile = nuxtApp.options.build.transpile
        .filter((entry) => entry !== 'yaml')
    },
    'vite:config': (viteConfig) => {
      if (viteConfig.plugins) {
        for (const p of viteConfig.plugins) {
          if (p && typeof p === 'object' && 'name' in p &&
              (p.name === '@tailwindcss/vite:generate:serve' || p.name === '@tailwindcss/vite:generate:build') &&
              'transform' in p) {
            const transform = p.transform as any
            if (transform?.filter?.id?.exclude) {
              transform.filter.id.exclude.push(/[?&]direct\b/)
            }
          }
        }
      }
    },
    'vite:extendConfig': (viteInlineConfig) => {
      // NUXT_B7002: @nuxt/content and @nuxtjs/mdc register
      // vite.optimizeDeps.include entries (slugify, remark-*, rehype-*,
      // parse5, unist-util-visit, unified, debug, extend) that cannot be
      // resolved in dev. This hook runs after all `vite:config` hooks
      // (including the modules'), so filtering here actually sticks.
      // The modules work fine without pre-bundling these.
      const optimizeDeps = (viteInlineConfig as { optimizeDeps?: { include?: unknown[] } }).optimizeDeps
      if (optimizeDeps?.include) {
        const unresolvable = new Set([
          'slugify',
          'remark-gfm',
          'remark-emoji',
          'remark-mdc',
          'remark-rehype',
          'rehype-raw',
          'parse5',
          'unist-util-visit',
          'unified',
          'debug',
          'extend',
        ])
        optimizeDeps.include = optimizeDeps.include.filter((entry) => {
          if (typeof entry !== 'string') return true
          const leaf = entry.split('>').pop()?.trim() ?? entry
          return !unresolvable.has(leaf)
        })
      }
    },
  }
})
