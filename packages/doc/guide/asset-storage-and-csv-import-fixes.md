# Asset Storage, S3-Compatible Drivers & CSV Import Fixes

## What failed

1. **Docker build failed during prerender.** `pnpm site` runs a production
   prerender pass without deployment secrets. The fail-fast checks in
   `packages/auth/lib/auth.ts` and `packages/site/server/plugins/config-check.ts`
   ran during that pass and threw on missing `NUXT_BETTER_AUTH_URL` /
   required production env vars.
2. **CSV import and Pexels downloads crashed in production.** Asset creation
   called `storeFileLocally`, which came from the `nuxt-file-storage` module.
   The module injected its server utils through `addServerScanDir`; those
   auto-imported globals are not present in the Nitro v3 production bundle, so
   dev worked while production failed at request time with `ReferenceError`.
3. **S3 support was half-wired.** Writes used `AssetBlobStore`, but asset serve
   routes, deletes, and publishing plugins still read local paths directly.

## How asset storage works now

`packages/shared/server/services/asset-blob-store.ts` is the single byte store:

```ts
interface AssetBlobStore {
  put(key: string, body: Buffer, contentType: string): Promise<{ url: string }>
  get(key: string): Promise<Buffer>
  delete(key: string): Promise<void>
}
```

- **Default: local mount.** With `NUXT_ASSET_STORAGE_DRIVER` unset (or anything
  other than `s3`), bytes live under `NUXT_FILE_STORAGE_MOUNT` (default
  `./upload/files`) at `userFiles/<userId>/<filename>`. No cloud account is
  needed.
- **Optional: S3-compatible storage.** Set `NUXT_ASSET_STORAGE_DRIVER=s3` and:

```bash
NUXT_ASSET_STORAGE_S3_ENDPOINT=https://...       # AWS S3, Cloudflare R2, MinIO, Backblaze B2, ...
NUXT_ASSET_STORAGE_S3_REGION=us-east-1
NUXT_ASSET_STORAGE_S3_BUCKET=<bucket>
NUXT_ASSET_STORAGE_S3_ACCESS_KEY_ID=<access-key-id>
NUXT_ASSET_STORAGE_S3_SECRET_ACCESS_KEY=<secret-access-key>
# Optional: public base URL for browser-visible asset URLs (e.g. CDN)
# NUXT_ASSET_STORAGE_S3_PUBLIC_BASE_URL=https://assets.example.com
```

`@aws-sdk/client-s3` talks to any S3-compatible provider through a custom
`endpoint` with `forcePathStyle: true`. `requestChecksumCalculation` and
`responseChecksumValidation` are set to `WHEN_REQUIRED` so providers such as
R2, MinIO, and B2 do not reject the newer default CRC32 checksum headers.

`nuxt-file-storage` was removed because it is local-only (it only accepts a
`fileStorage.mount` path) and its auto-imported globals were the source of the
production crash. Removing it does not remove S3 support.

### Request-time asset funnel

- **Writes:** multipart upload, chunked upload, URL import, CSV import,
  Pexels/Canva/Google Drive downloads, CLI post media, carousel export, and
  `assetService.createFromBuffer` / `createFromUrl` / `createFromBase64` all go
  through `useAssetBlobStore().put()`.
- **Reads:** `/api/v1/assets/serve/[filename]`, `/api/v1/assets/serve/[...path]`,
  and `/assets/public/[filename]` read via `useAssetBlobStore().get()`.
- **Deletes:** single and bulk delete remove objects through `deleteAssetBlob()`
  so S3 objects are not orphaned.
- **Social publishing:** X, LinkedIn, LinkedIn Page, Bluesky and Snapchat read
  asset bytes with `readAssetBlob()` and optimize with `reduceImageBuffer()`,
  instead of assuming a local file path.
- **Chunk staging:** upload chunks now live under
  `<NUXT_FILE_STORAGE_MOUNT>/chunks` instead of a hardcoded `upload/chunks`.

### Limits and notes

- Private buckets without public access or a CDN need presigned URLs, which
  are not implemented yet; set `NUXT_ASSET_STORAGE_S3_PUBLIC_BASE_URL` for a
  public/CDN base or keep the bucket public.
- Design-studio public outputs, fonts and shape packs
  (`packages/tools/server/utils/design-asset-store.ts`) stay on the local mount
  and do not use the S3 driver; only saved user assets do.
- S3 configuration is deployment-level `.env` configuration, not an in-app
  per-user setting.

## Related fixes

- **Prerender guards:** production config checks return early when
  `import.meta.prerender` is true and still fail fast on a real server boot.
- **Docker/Coolify migrations:** the Dockerfile now defaults
  `DB_MIGRATE_ON_BOOT=1` (with `DRIZZLE_MIGRATIONS_DIR=/usr/app/.output/migrations`)
  and the Coolify guide includes it, so fresh deployments apply migrations
  before serving traffic. Set `DB_MIGRATE_ON_BOOT=0` to manage migrations
  out-of-band.
- **CSV import failures:** if a row's `image_url` cannot be downloaded, the
  import fails with `Row N: Failed to download image <url>` instead of creating
  a scheduled post with no media. Chunks and CSV imports still detach asset
  media cleanly.
- **No arbitrary URL asset rows:** `POST /api/v1/assets` with a JSON body only
  imports remote URLs by fetching the bytes into the blob store; it no longer
  inserts metadata rows pointing at arbitrary external URLs. `image_url` URL
  imports still validate extensions and size caps.
- **Business-scoped imports:** Pexels, Canva and Google Drive downloads accept
  and validate an optional `businessId`, and the galleries send the active
  business so imported assets are owned by that workspace.
- **Image editor deep links:** `/tools/image-editor?imageId=<assetId>` now
  resolves the asset row and loads its stored `url` (any extension/local or
  S3), instead of hardcoding `/api/v1/assets/serve/<id>.png`. The media gallery
  passes the asset id.

## Verification

Run the Docker-like prerender build (no env required):

```bash
env -u NUXT_BETTER_AUTH_URL -u BETTER_AUTH_SECRET -u NUXT_TURSO_DATABASE_URL \
  NODE_ENV=production pnpm site
```

Then exercise the dev/production server with a throwaway user:

- multipart upload → serve (authenticated + signed anonymous) → delete → 404
- CSV `image_url` success and failure (failure returns 400 and creates no post)
- Pexels download with a valid `businessId` and with an invalid business (403)
- `/tools/image-editor?imageId=<assetId>` loads the asset request successfully
- `GET /api/auth/get-session` and `/api/v1/agent/flue` respond without a
  500 on a production build

Related tests: `verify-core-media.spec.ts`, `bulk-scheduler/csv-import.spec.ts`,
`tools/image-editor.spec.ts`.
