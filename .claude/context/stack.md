---
name: stack
description: Technology stack, library choices, and the reasoning behind them. Load when working with specific technologies or making decisions about libraries and tools.
triggers:
  - "library"
  - "package"
  - "dependency"
  - "which tool"
  - "technology"
edges:
  - target: context/decisions.md
    condition: when the reasoning behind a tech choice is needed
  - target: context/conventions.md
    condition: when understanding how to use a technology in this codebase
  - target: context/setup.md
    condition: when setting up the development environment
  - target: patterns/add-service.md
    condition: when working with Drizzle ORM
last_updated: 2026-09-13
---

# Stack

## Core Technologies

- **Nuxt 4** (future compatibility version 5) — Full-stack Vue framework with SSR, auto-imports, and file-based routing
- **Vue 3** — Composition API only, avoid Options API
- **TypeScript** — All code in TypeScript, strict mode
- **pnpm** — Package manager with workspace support for monorepo

## Key Libraries

- **Drizzle ORM** — Database access layer, preferred over raw SQL. Use Query API (`db.query.table.findMany`) for reads
- **Better Auth** — Authentication framework (not yet fully integrated but available)
- **Nuxt UI v4** — 125+ accessible Vue components with Tailwind CSS theming
- **VueUse** — Composables for common utilities (useFetch, useStorage, etc.)
- **Tailwind CSS** — Utility-first CSS framework
- **Echarts** — Charts and data visualization
- **Embla Carousel** — Carousel/slider component
- **Zod** — Data validation for API endpoints
- **dayjs** — Date/time manipulation
- **Nuxt Content** — Markdown-based documentation/blog system
- **pi SDK** (`@earendil-works/pi-coding-agent`) — Agent runtime in `packages/agent`: sessions, tools (`typebox` schemas), model routing (`ModelRuntime`), in-process
- **scrapegraph-js** — ScrapeGraphAI Node SDK; default scraper for `scrape_url` and the `scrapegraph_*` tools
- **Vercel AI SDK** (`ai` + `@ai-sdk/openai|google`) — Embeddings (`embedMany`) for Turso-native RAG
- **unpdf / mammoth** — PDF and DOCX text extraction for document ingestion
- **yt-dlp + ffmpeg** — Pinned CLI binaries (Docker image) for `download_video`
- **FastAPI** — Optional Python tools sidecar (`packages/python-tools`), user-run and user-configured

## What We Deliberately Do NOT Use

- No Options API — must use Composition API with `<script setup>`
- No class components — functional components only
- No enums — use `const` objects instead
- No Redux/Pinia for global state — prefer VueUse composables and local state
- No raw SQL in route handlers — all database access through service layer
- No separate backend for app logic — agent execution is in-process; the Python sidecar is optional and only for Python-only tools
- No litellm / DSH bridge — provider routing goes through pi `ModelRuntime`

## Version Constraints

- Nuxt 5.0.0-alpha.0 with Nitro 3.0.261211-rc, Vite 8.4.4, Vue 3.5.47, `@nuxt/vite-builder` 5.0.0-alpha.0 — all 17 layers use `nitroLegacy: true` + `experimental.nitroAutoImports: true`; see `packages/doc/guide/nuxt5-migration.md`
- Drizzle ORM v0.45 via catalog
- Vue 3.5 via catalog
- Node.js `^22.22.3 || ^24.15.0 || >=26.0.0` (root `package.json` `engines`, `.nvmrc` = 26) — floor imposed by `@nuxtjs/seo` v6; the pi SDK needs 22.19+
- pi packages pinned at `0.85.1`; `@flue/runtime` stays at `2.1.1` because 2.2+ requires pi `^1.5.0`; `scrapegraph-js` at `2.2.1`
- Held back in the 2026-12-17 refresh: `h3` (direct catalog stays 1.15.11; Nuxt 5's Nitro 3 nests h3 2.0.8, so h3 v2 multipart/redirect contracts apply in server routes), `unpdf` (major 3), root `pnpm` devDependency (packageManager stays `pnpm@12.5.1`)
- Catalog pins `better-auth` + `@better-auth/*` at `1.7.30`, `@nuxtjs/seo` family at `6.2.1`, and `@tanstack/vue-virtual` 3.13.60 / `@tanstack/virtual-core` 3.20.0 via `overrides`
- Peer-floor overrides from the same refresh: `hono@<4.13.17` → `4.13.27` (evlog 2.40 peer), `vite@>=8.0.0` → `8.4.4` (`@nuxt/vite-server` peer; keeps VitePress's 5.x), `devframe` → `1.2.6` (matches `@devframes/agentic@1.2.6`; the 1.5 peer target is unpublished). Remaining `pnpm peers check` warnings are pre-existing: `cssnano` 7 vs htmlnano, `mermaid` 12 vs vitepress-plugin-mermaid, `typescript` 7 vs `@typescript-eslint`, and old `oxc-parser`/`unplugin` snapshots
