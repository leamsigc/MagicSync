---
name: asset-storage-deploy-fixes
description: Diagnose and fix production-only asset creation, Nuxt 5/Nitro prerender Docker failures, and S3-compatible asset storage gaps in MagicSync. Trigger on CSV/Pexels/upload failures with "storeFileLocally is not defined", Docker build failures on missing production env vars during `pnpm site`, or work on `AssetBlobStore`, asset serve/delete routes, and storage env configuration.
---

# Asset storage / deploy fixes

Read first:

- `packages/shared/server/services/asset-blob-store.ts` — `AssetBlobStore`
  (`put`, `get`, `delete`), local default and optional S3-compatible driver.
- `packages/shared/server/utils/asset-utils.ts` — `assetStoredFilename`,
  `readAssetBlob`, `deleteAssetBlob`, path-safety regex.
- `packages/shared/server/services/asset.service.ts` — `createFromBuffer`,
  `createFromUrl`, `createFromBase64`, `storeBuffer`.
- `packages/assets/server/api/v1/assets/serve/[filename].get.ts` and
  `packages/assets/server/routes/assets/public/[filename].get.ts`.
- `packages/site/server/plugins/config-check.ts` and
  `packages/auth/lib/auth.ts`.
- `.env-example` — `NUXT_FILE_STORAGE_MOUNT` and optional
  `NUXT_ASSET_STORAGE_S3_*` variables.

## Rules

1. **Never write asset bytes with `fs.writeFile` or `storeFileLocally`.** Route
   every write through `AssetBlobStore.put()` via the `AssetService` funnel so
   local and S3 modes stay in sync.
2. **Reads and deletes use the same driver.** Serve routes and social plugins
   must use `useAssetBlobStore().get()` / `readAssetBlob()`, and deletes use
   `deleteAssetBlob()`. Local `/upload/files` paths are only a fallback layout,
   not an API contract.
3. **Keep local as the default.** `NUXT_ASSET_STORAGE_DRIVER` defaults to
   `local`; S3/S3-compatible providers (AWS S3, R2, MinIO, Backblaze B2) are
   opt-in via env vars. Never require S3 for normal installs.
4. **S3-compatible compatibility:** keep `forcePathStyle: true`, the custom
   `endpoint`, and `requestChecksumCalculation` / `responseChecksumValidation`
   set to `WHEN_REQUIRED` so non-AWS providers work.
5. **Prerender vs boot:** `import.meta.prerender` must skip production env
   validation; real server boot still fails fast. Add new production env checks
   to the prerender guard too.
6. **No arbitrary metadata URL rows:** accept URL imports only by fetching
   bytes through `safeFetch` with extension/size caps into the blob store.
7. **CSV `image_url` failures are errors:** fail the row/import with the URL
   instead of scheduling a post without media.
8. **Bounded filenames:** resolve stored filenames from
   `metadata.storedPath` or the URL basename and validate with
   `SAFE_PATH_SEGMENT` (`^(?!\.{1,2}$)[A-Za-z0-9._-]+$`).

## Verify

```bash
# Docker-like build must prerender without deployment env:
env -u NUXT_BETTER_AUTH_URL -u BETTER_AUTH_SECRET -u NUXT_TURSO_DATABASE_URL \
  NODE_ENV=production pnpm site

# Dev/production checks:
pnpm audit:layers
# throwaway-user smoke: upload → serve → signed URL → delete; CSV good/bad
# image_url; Pexels with valid/invalid businessId; image-editor deep link.
pnpm --filter @local-monorepo/site exec playwright test \
  tests/e2e/verify-core-media.spec.ts \
  tests/e2e/bulk-scheduler/csv-import.spec.ts \
  tests/e2e/tools/image-editor.spec.ts
```

For user-facing route changes, capture `captureRouteAction()` screenshots into
`packages/doc/public/img/screenshots/<slug>/<action>.png`.
