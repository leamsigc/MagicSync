import { defineNuxtConfig } from 'nuxt/config'
import { readdirSync, statSync, existsSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import { evlogRedact } from "../shared/config/evlog-redact"

const currentDir = dirname(fileURLToPath(import.meta.url))

// Blog posts live at /blogs/<slug> but were historically also reachable (as
// soft-404s) at root level because the sitemap emitted unprefixed paths.
// Generate 301s from the content directory so any crawled root-level URL
// passes its signals to the canonical /blogs/<slug> version.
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
  blogSlugs.map(slug => [`/${slug}`, { redirect: { to: `/blogs/${slug}`, statusCode: 301 } }])
)

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2026-09-07',
  routeRules: {
    // nuxt-ai-ready v3 (bundled by @nuxtjs/seo v6) negotiates Markdown on the
    // `Accept` header. A cached SWR response keyed without `accept` skips that
    // negotiation (the module warns). Existing swr options are preserved.
    "/": { swr: 1200, cache: { varies: ['accept'] } },
    "/blog": { swr: true, cache: { varies: ['accept'] } },
    "/blog/**": { swr: 1200, cache: { varies: ['accept'] } },
    "/app/**": { swr: false, robots: false, prerender: false },
    // Baseline security headers for every response. The CSP is intentionally
    // conservative-but-practical: Nuxt hydrates with inline scripts, so
    // 'unsafe-inline' stays until a nonce strategy lands — object-src,
    // base-uri, frame-ancestors and form-action still do real work.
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
    // No CORS on the authenticated API: the app is same-origin. The CLI and
    // MCP clients send credentials as headers and are not browser callers.
    '/api/v1/**': {
      cors: false
    },
    // Cross-origin isolation for on-device WASM tools (TTS, etc.)
    // — copied here so Vite dev-server middleware also picks them up.
    '/app/tools/**': {
      headers: {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'credentialless',
      },
    },
    // `/home` is an exact duplicate of `/` — consolidate all signals on `/`.
    '/home': { redirect: { to: '/', statusCode: 301 } },
    ...blogRootRedirects,
    // Dev/internal routes: emit `X-Robots-Tag: noindex` so Google drops them.
    // NOTE: intentionally NOT blocked in robots.txt — a crawl block would
    // prevent Google from re-crawling and seeing the noindex. They are also
    // removed from the sitemap (see sitemap.exclude below).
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
  // debug: true,
  experimental: {
    viteEnvironmentApi: true,
    typescriptPlugin: true,
    nitroAutoImports: true,
    // The Apple-style calendar slides its grid with the View Transitions API;
    // `::view-transition-*` rules for it live in packages/ui/app/assets/css/main.css
    viewTransition: true
  },
  future: {
    compatibilityVersion: 5
  },
  // Sourcemaps off in committed config: every client, server and Nitro chunk
  // otherwise emits a .map, which costs minutes per production build.
  // Re-enable locally with NUXT_SOURCEMAP=1 when prod debugging needs stacks.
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
    serverOptions: {
      timeout: 300000,
    },
    // papaparse must stay external: bundling it into the Nitro server output
    // lets an SSR transform rewrite `typeof window` inside its worker-blob
    // template string, producing unparseable JS that kills prerender with
    // `RollupError: Expected ',', got 'undefined'`. Kept as a runtime
    // require instead (used by bulk-scheduler csv-import.post.ts).
    externals: {
      external: ['papaparse'],
      // unhead must be bundled, never external: Nitro's node_modules trace
      // prunes .output/server/node_modules/unhead/dist down to minify.mjs
      // only, so the runtime `unhead/server|utils|plugins` imports in
      // nitro.mjs/entry.mjs/renderer/og-image crash boot with
      // ERR_MODULE_NOT_FOUND unhead/dist/server.mjs — and the vite SSR pass
      // rewrites other app-chunk imports to dangling pnpm-store relative
      // paths (`../../../../unhead@3.4.2.../node_modules/unhead/dist/minify.mjs`).
      // Inlining removes every runtime unhead resolution at once.
      inline: ['unhead'],
    },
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
    // Database
    TURSO_DATABASE_URL: process.env.NUXT_TURSO_DATABASE_URL,
    TURSO_AUTH_TOKEN: process.env.NUXT_TURSO_AUTH_TOKEN,
    // Session
    SESSION_PASSWORD: process.env.NUXT_SESSION_PASSWORD,
    // Better Auth
    BETTER_AUTH_SECRET: process.env.NUXT_BETTER_AUTH_SECRET,
    BETTER_AUTH_URL: process.env.NUXT_BETTER_AUTH_URL,
    // Mailgun
    MAILGUN_API_KEY: process.env.NUXT_MAILGUN_API_KEY,
    MAILGUN_DOMAIN: process.env.NUXT_MAILGUN_DOMAIN,
    MAIL_FROM_EMAIL: process.env.NUXT_MAIL_FROM_EMAIL,
    // File Storage
    FILE_STORAGE_MOUNT: process.env.NUXT_FILE_STORAGE_MOUNT,
    // OpenAI
    OPENAI_API_KEY: process.env.NUXT_OPENAI_API_KEY,
    // Pexels
    PEXELS_API_KEY: process.env.NUXT_PEXELS_API_KEY,
    // Google Generative AI
    googleGenerativeAiApiKey: process.env.NUXT_GOOGLE_GENERATIVE_AI_API_KEY,
    // Social media 
    // Google
    GOOGLE_CLIENT_ID: process.env.NUXT_GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.NUXT_GOOGLE_CLIENT_SECRET,
    // Facebook
    FACEBOOK_CLIENT_ID: process.env.NUXT_FACEBOOK_CLIENT_ID,
    FACEBOOK_CLIENT_SECRET: process.env.NUXT_FACEBOOK_CLIENT_SECRET,
    FACEBOOK_CONFIG_ID: process.env.NUXT_FACEBOOK_CONFIG_ID,
    // Tiktok
    TIKTOK_CLIENT_ID: process.env.NUXT_TIKTOK_CLIENT_ID,
    TIKTOK_CLIENT_SECRET: process.env.NUXT_TIKTOK_CLIENT_SECRET,
    // Twitter
    TWITTER_CLIENT_ID: process.env.NUXT_TWITTER_CLIENT_ID,
    TWITTER_CLIENT_SECRET: process.env.NUXT_TWITTER_CLIENT_SECRET,
    // LinkedIn
    LINKEDIN_CLIENT_ID: process.env.NUXT_LINKEDIN_CLIENT_ID,
    LINKEDIN_CLIENT_SECRET: process.env.NUXT_LINKEDIN_CLIENT_SECRET,
    // GitHub
    GITHUB_CLIENT_ID: process.env.NUXT_GITHUB_CLIENT_ID,
    GITHUB_CLIENT_SECRET: process.env.NUXT_GITHUB_CLIENT_SECRET,
    // Discord
    DISCORD_CLIENT_ID: process.env.NUXT_DISCORD_CLIENT_ID,
    DISCORD_CLIENT_SECRET: process.env.NUXT_DISCORD_CLIENT_SECRET,
    // Reddit
    REDDIT_CLIENT_ID: process.env.NUXT_REDDIT_CLIENT_ID,
    REDDIT_CLIENT_SECRET: process.env.NUXT_REDDIT_CLIENT_SECRET,
    // Dribbble
    DRIBBBLE_CLIENT_ID: process.env.NUXT_DRIBBBLE_CLIENT_ID,
    DRIBBBLE_CLIENT_SECRET: process.env.NUXT_DRIBBBLE_CLIENT_SECRET,
    // YouTube
    YOUTUBE_CLIENT_ID: process.env.NUXT_YOUTUBE_CLIENT_ID,
    YOUTUBE_CLIENT_SECRET: process.env.NUXT_YOUTUBE_CLIENT_SECRET,
    // Threads
    THREADS_CLIENT_ID: process.env.NUXT_THREADS_CLIENT_ID,
    THREADS_CLIENT_SECRET: process.env.NUXT_THREADS_CLIENT_SECRET,
    // Instagram
    INSTAGRAM_CLIENT_ID: process.env.NUXT_INSTAGRAM_CLIENT_ID,
    INSTAGRAM_CLIENT_SECRET: process.env.NUXT_INSTAGRAM_CLIENT_SECRET,
    // Wordpress
    WORDPRESS_CLIENT_ID: process.env.NUXT_WORDPRESS_CLIENT_ID,
    WORDPRESS_CLIENT_SECRET: process.env.NUXT_WORDPRESS_CLIENT_SECRET,
    public: {
      // Viewer OAuth providers for fan pages (B4). Only advertised when the
      // deployment sets the provider's client id + secret; see
      // packages/auth/lib/auth.ts.
      twitchOAuthEnabled: Boolean(process.env.NUXT_TWITCH_CLIENT_ID && process.env.NUXT_TWITCH_CLIENT_SECRET),
      kickOAuthEnabled: Boolean(process.env.NUXT_KICK_CLIENT_ID && process.env.NUXT_KICK_CLIENT_SECRET),
    },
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

  // Self-alias for the composition root. A handful of library components render
  // copy that belongs to the page that mounts them (PostModalContent speaks for
  // posts.json, the video-cropper panels speak for the cropper page's index.json).
  // The root project has no `#layers/*` name, so before this alias those reads
  // were 6-to-8 level `../..` traversals back into packages/site — correct, but
  // invisible and one move away from breaking. `#site/...` makes every such read
  // greppable. The correct long-term fix is a locale JSON per component; see
  // .claude/patterns/layer-restructure.md.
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
    // NUXT_APP_URL is unset in some deploys (Coolify) — fall back instead of
    // emitting "baseUrl is required" on every SSR render. Must stay an
    // absolute production URL for valid SEO hreflang/canonical tags.
    baseUrl: process.env.NUXT_APP_URL || process.env.NUXT_BASE_URL || process.env.APP_URL || 'https://magicsync.dev',
    locales: [
      { code: 'en', language: 'en-US', name: 'English' },
      { code: 'es', language: 'es-ES', name: 'Español' },
      { code: 'de', language: 'de-DE', name: 'Deutsch' },
      { code: 'fr', language: 'fr-FR', name: 'Français' }
    ],
    defaultLocale: 'en',
    strategy: 'prefix_except_default',
    // bundle: ''
  },
  site: {
    url: "https://magicsync.dev",
    name: "MagicSync - Social Media Management Made Easy"
  },
  sitemap: {
    exclude: [
      '/app/**',
      // Dev/internal routes must never appear in the sitemap. They are ALSO
      // noindexed via routeRules below (robots.txt blocking would prevent
      // Google from re-crawling and honoring the noindex).
      '/ui-preview/**',
      '/twitter-mock',
      '/_scripts',
      // Duplicate homepage variant — now 301'd to `/`.
      '/home',
    ],
  },
  robots: {
    disallow: [
      '/app/**',
    ]
  },
  ogImage: {
    // zeroRuntime: true causes issues with dynamic content pages that use
    // defineOgImage(page.value?.ogImage) — disable for stability
  },
  // @nuxtjs/seo v6 bundles nuxt-ai-ready v3 (on by default): /llms.txt and bot
  // negotiation come for free, no module entry needed. NOTE: a hand-written
  // packages/site/public/llms.txt already exists — see the migration wiki.
  aiReady: {
    // v3's optional DB-backed MCP "site tools" need drizzle-orm ^1.0.0-rc.4;
    // this repo pins drizzle-orm 0.45.x (packages/db) and serves MCP tools via
    // @nuxtjs/mcp-toolkit, so disable only the database sub-feature. llms.txt +
    // bot negotiation stay on.
    database: false,
  },
  //
  // v6 also bundles nuxt-skew-protection v2 (on by default). This app ships a
  // single Docker image with no rolling/push channel, so opt out — otherwise
  // assets are persisted under node_modules/.cache/nuxt-seo/skew-protection.
  skewProtection: false,
  seoUtils: {
    // twitter:card is deprecated — Open Graph is the modern standard.
    // Disable automatic twitter meta inference so unhead doesn't emit
    // `[unhead] twitter:card is deprecated` on every page view.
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
    // Optional: only log specific routes (supports glob patterns)
    include: ['/api/**'],
    // Optional: exclude specific routes from logging
    exclude: ['/api/_nuxt_icon/**'],
  },
  // Header rules live at top level (not under `nitro:`) so that
  // Nuxt applies them through both production (Nitro) and dev mode.
  // (Consolidated into the single `routeRules` block above — a duplicate
  // key here used to silently overwrite the redirect/noindex rules.)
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
      external: ['papaparse'],
    },
    // Vite dev-server must also send the isolation headers so `/_nuxt/*`,
    // `/@fs/*`, and `/@vite/*` responses carry them. Without this, the page
    // HTML gets COOP/COEP via Nitro but the JS modules don't, so the page
    // still reports `crossOriginIsolated === false`.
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
