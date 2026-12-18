# Asset blob store and production-only Nuxt failures

**When to use:** asset uploads/downloads work in dev but fail only in a Nitro
production build, Docker CI fails while prerendering for missing env vars, or
you are changing asset storage / adding an S3-compatible provider.

**Task skill:** `packages/doc/skills/asset-storage-deploy-fixes/SKILL.md`
**Wiki:** `packages/doc/guide/asset-storage-and-csv-import-fixes.md`

## Failure modes

1. **Auto-imported module globals vanish in production.** `nuxt-file-storage`
   injected `storeFileLocally` via `addServerScanDir`; Nuxt 5 / Nitro v3
   production output had no such global, so requests threw `ReferenceError`
   even though the build succeeded. Remove local-only storage modules and call
   an explicitly imported seam.
2. **Prerender runs with no deployment secrets.** Production config checks in
   Nitro plugins/auth throw during `pnpm site` unless they return early on
   `import.meta.prerender`. Keep the check at real server boot.
3. **Storage seam half-wired.** `put()` can use S3 while serve routes, deletes
   or publishing plugins still read `fs.readFile(localPath)`. Use the store for
   all three operations (`put`, `get`, `delete`).
4. **S3-compatible providers reject AWS default checksum headers.** Set
   `requestChecksumCalculation` and `responseChecksumValidation` to
   `WHEN_REQUIRED`, keep `forcePathStyle: true` and pass the provider endpoint.

## Fix shape

- Keep one `AssetBlobStore` (`packages/shared/server/services/asset-blob-store.ts`)
  with local default (`NUXT_FILE_STORAGE_MOUNT`, default `./upload/files`) and
  optional S3 driver (`NUXT_ASSET_STORAGE_DRIVER=s3` +
  `NUXT_ASSET_STORAGE_S3_*`).
- Route all creation paths through `AssetService.createFromBuffer/Url/Base64`
  → `storeBuffer` → `put`; serve/public/legacy routes through `get`; deletes
  through `deleteAssetBlob`; plugin uploads through `readAssetBlob` +
  `reduceImageBuffer`.
- Resolve filenames safely from `metadata.storedPath` or URL basename with a
  strict segment regex (reject `.` / `..` and path separators).
- Fail CSV import when a remote `image_url` cannot be downloaded; do not
  schedule a post silently missing its media.
- Add `import.meta.prerender` guards to every production env check and include
  `DB_MIGRATE_ON_BOOT=1` in Docker/Coolify deploy docs.

## Proof

Run the Docker-like build with env vars removed (`env -u ... NODE_ENV=production
pnpm site`), then a production bundle smoke test with a throwaway user:
multipart upload → serve (auth + signed) → delete → 404; CSV good/bad image
URL; Pexels with valid/invalid `businessId`; image-editor `?imageId=<assetId>`;
`GET /api/auth/get-session` and the flue route return non-500. Capture route
screenshots for any UI route changed.
