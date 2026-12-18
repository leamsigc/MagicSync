---
title: Changelog
description: New features, fixes, and changes in MagicSync.
editLink: false
---

# Changelog

All notable changes to MagicSync are documented in this file.

This project follows the spirit of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/). Older release notes are available on [GitHub Releases](https://github.com/leamsigc/magicsync/releases).

## [Unreleased]

## [0.0.4] - 2026-12-18

_Changes below cover work since the last stable release (`0.0.2-stable`)._

### Added

- **Live streaming and unified chat**
  - Facebook Page Live and YouTube Live creation, with RTMPS ingestion details returned once and stream keys kept encrypted.
  - Honest TikTok live-video behavior: creation returns `501` with the partner-API limitation; custom RTMPS destinations remain available.
  - Unified cross-platform live chat with REST history, SSE live stream, OBS overlay tokens/pages, and a platform filter supporting one platform or `ALL` (case-insensitive and whitespace-safe).
  - Full guide: [Live Streaming & Unified Chat](https://magicsync.dev/guide/live-streaming).
- **Image Editor / Design Studio**
  - Keyboard clipboard shortcuts: `Ctrl+C`, `Ctrl+X`, `Ctrl+V`, and `Ctrl+Shift+Z` redo.
  - Pasted/cloned layers receive fresh layer IDs, making them visible and manageable in the Layers panel.
  - Restored built-in shape controls (`rect`, `circle`, `triangle`, etc.) and added a stable test ID for the onboarding tutorials button.
  - Scrolling inside the Carousel Creator layout picker so all templates remain reachable at normal viewport sizes.
- **Public tools**
  - Text Behind Image editor is localized with new message keys and uses blob-based downloads for reliable large-image exports under the site CSP.
  - Text Behind Image upload optimization now enforces dimension/size checks.
  - Audio player components load audio via `loadBlob()` and register WaveSurfer listeners before loading, fixing silent playback under CSP.
  - My Templates page is localized (English, Spanish, French, German).
  - Menu-board output is sanitized server-side before being returned.
- **MCP**
  - Content write MCP tool now requires the `full` MCP scope.
- **Deployment and configuration**
  - `.env-example` is now a complete reference for every project environment variable, including provider keys, S3-compatible asset storage, live polling, stats retention, agent logging, and deployment secrets. Duplicate entries were removed.
  - Added/updated Coolify, self-hosting, Docker setup, and live streaming documentation.
- **Verification**
  - Added comprehensive acceptance E2E coverage for platform auth, public pages, billing, business setup, dashboards, publishing, live streaming, media, notifications, AI tools, bulk scheduling, content board, and public tools.

### Changed

- **Runtime and dependencies**
  - Upgraded to Nuxt `5.0.0-alpha.0`, Nitro `3.0.261211-rc` (v3), Vite `8.4.4`, Vue `3.5.47`, and Vue Router `5.7.2`.
  - Refreshed the workspace dependency catalog and lockfile, including Nuxt UI `4.13.3`, Nuxt SEO `6.2.1`, Nuxt Content `3.17.0`, Nuxt i18n `10.8.0`, `nuxt-auth-utils` `0.6.5`, and `nuxt-og-image` `7.4.1`.
  - Updated all 17 package `nuxt.config.ts` files for Nuxt 5. Obsolete Nuxt 4 options (`future.compatibilityVersion`, `experimental.viteEnvironmentApi`) were removed.
  - Kept `nitroLegacy: true` and `experimental.nitroAutoImports: true` as a transitional compatibility layer for existing server code and third-party modules while on Nuxt 5 alpha.
  - Updated Nitro/Vite SSR externalization for CommonJS dependencies (`yaml`, `dayjs`, `papaparse`, `unhead`, `twitter-api-v2`) and added missing direct runtime dependencies across layers.
- **Authentication and sessions**
  - `nuxt-auth-utils` now seals sessions using `NUXT_APP_SECRET`; the stale `NUXT_SESSION_PASSWORD` option was removed from runtime config and environment docs/scripts.
  - Facebook OAuth scopes now include `publish_video` for Page Live creation; existing Pages must reconnect to grant the new scope.
  - OAuth callback redirects and API-key credential routes now return responses correctly under h3 v2; public URL validation applies to credential and Python backend URLs.
- **Uploads and APIs**
  - Multipart upload handlers now decode h3 v2 `Uint8Array` form fields as UTF-8 strings (assets index/chunk uploads, AI document uploads, and bulk-scheduler CSV import), fixing corrupted IDs and false `403` responses.
  - Bulk Generate now counts only rows whose custom variables are filled and uses named modal close handlers.
  - Template and invitation screens include localized copy.
- **Deployment**
  - Docker boot migrations are documented and remain opt-in through `DB_MIGRATE_ON_BOOT=1` with `DRIZZLE_MIGRATIONS_DIR` baked into the image.
  - Self-hosting and Coolify guides now reflect the current environment-variable and deployment requirements.

### Fixed

- Fixed Nuxt 5 dev/build failures caused by CJS dependencies evaluated through Vite's ESM module runner (`require is not defined`, missing default exports), including `yaml`, `dayjs`, and `twitter-api-v2`.
- Fixed markdown route resolution for `/index.md` by adding the `@nuxt/content` and `minimark` dependencies to the site package.
- Fixed live chat aggregation: omitted/blank/`ALL` filters now aggregate every active platform, and platform filters are case-insensitive; relay subscriber errors are isolated so one broken subscriber cannot stop delivery.
- Fixed live session and destination cleanup: ending a session is idempotent, ended sessions reject new destinations, and destination keys/tokens are not listed again after creation.
- Fixed media asset uploads, chunked uploads, AI document uploads, and CSV imports failing with bad business/account IDs due to undecoded multipart fields.
- Fixed Image Editor paste/cut/redo behavior, duplicate layer IDs after paste, missing shape controls, and missing shape-button test identifiers.
- Fixed upload resizing enforcement in Text Behind Image and replaced CSP-sensitive object-URL audio loading with direct blob decoding.
- Fixed menu-board HTML injection risk by sanitizing submitted HTML before storage/return.
- Fixed signed URL handling to use `NUXT_SIGNED_URL_SECRET` or a persisted per-mount secret instead of a derivable app-URL/mount hash; missing/writable-mount failures now produce explicit errors.
- Hardened outbound URL fetching with SSRF protection across IPv4-mapped/translated IPv6, NAT64, and 6to4 forms, redirect re-validation, and response caps.
- Fixed API callback redirects to return `sendRedirect()` so redirects are not dropped.
- Fixed asset creation failing only in production (`storeFileLocally is not defined`) by removing the local-only `nuxt-file-storage` module and routing uploads, chunks, CSV/Pexels/Drive/Canva imports and social publishing through the explicitly imported `AssetBlobStore` (`put`/`get`/`delete`). Local mount remains the default; S3-compatible storage is optional.
- Fixed the production Docker/Coolify runtime crashing with `ERR_MODULE_NOT_FOUND: Cannot find package 'sharp'` by tracing `sharp` and its platform libvips bindings into `.output/server/node_modules`, and made `check-output-modules` fail when any bare static external import is missing from the traced output.
- Fixed Docker/Coolify prerender builds failing without deployment secrets by skipping production env validation during `import.meta.prerender` and supplying a build-only Better Auth secret placeholder during prerender (stripped from the runtime bundle; real server boot still requires `BETTER_AUTH_SECRET`), and defaulted `DB_MIGRATE_ON_BOOT=1` in the Docker image so fresh deployments apply migrations.
- Fixed asset serve/delete and social publishing for S3-compatible buckets (including R2/MinIO/B2 checksum compatibility), moved chunk staging under `NUXT_FILE_STORAGE_MOUNT`, and propagated/validated `businessId` for Pexels, Canva and Google Drive imports.
- Fixed CSV import scheduling posts without media when a remote `image_url` download failed (now returns `Row N: Failed to download image <url>`), rejected arbitrary external URL metadata asset rows, and fixed the Image Editor `?imageId=` deep link to resolve the asset's actual URL.

### Security

- Added multi-pass server-side HTML sanitization for public menu boards (removes scripts, embeds, event handlers, `srcdoc`, and dangerous `javascript:`/`vbscript:` URLs).
- Strengthened SSRF protection for image/video/model URL fetches, including IPv6 representations that route to blocked IPv4 addresses.
- Replaced derivable signed-URL secrets with a persisted random secret or required `NUXT_SIGNED_URL_SECRET`.
- Validated Python tool-backend base URLs through the same LLM URL policy used by AI provider settings.
- Removed stale secret naming and ensured `.env-example` contains placeholders only.

### Documentation and tooling

- Added the live streaming and unified chat guide, deployment/env updates, and a discoverable changelog page in the docs site.
- Added acceptance E2E suites and feature verification documents; expanded Playwright coverage for public tools, image editor, carousel creator, podcast, media, content board, billing, auth, and live sessions.
- Fixed stale test expectations, selectors, rate-limit handling, and fixture dependencies uncovered during the Nuxt 5 verification pass.

### Upgrade notes

- **Environment migration:** replace `NUXT_SESSION_PASSWORD` with `NUXT_APP_SECRET` in your `.env` and deployment secrets. Use `openssl rand -hex 32` to generate a stable value.
- **Install dependencies:** run `pnpm install` after pulling this release.
- **Nuxt 5 compatibility:** the project runs on Nuxt 5 alpha with Nitro v3 and retains the `nitroLegacy` compatibility layer for third-party modules. Expect `NUXT_B9003` compatibility notices from modules still importing Nitro v2-era runtime paths (`@nuxtjs/mcp-toolkit`, `evlog`, `@nuxt/hints`) until those modules migrate.
- **Docker/Coolify migrations:** the repository's `docker-compose.yml` sets `DB_MIGRATE_ON_BOOT=1`, so a Compose deployment applies pending migrations on container boot. If deploying the pre-built image through a custom Coolify Compose file that does not set this variable, add `DB_MIGRATE_ON_BOOT=1` to the service environment (the image already sets `DRIZZLE_MIGRATIONS_DIR=/usr/app/.output/migrations`).
- **Known limitations:** Image Editor property-change history tracking, layer rename UI, and some legacy lock/group hotkeys are not implemented yet; these remain documented test/backlog gaps.
