# CSP-safe browser media export and playback

**When to use:** a browser tool works in a standalone page but fails inside
MagicSync — `modern-screenshot`/`domToPng`/`domToBlob` exports miss images or
export at preview size, or wavesurfer/audio players load as dead at
`00:00 / 00:00`.

**Task skill:** `packages/doc/skills/csp-safe-media-export/SKILL.md`
**Wiki:** `packages/doc/guide/dependency-refresh-verification.md`

## Failure modes

1. The site CSP (`connect-src 'self' https: wss: ws:`) blocks `fetch()` of
   `blob:` and `data:` URLs. Libraries that fetch their own source fail
   silently in-app:
   - `modern-screenshot` fetches every `<img src>` to inline it; a `blob:`
     src is refused and replaced with a transparent placeholder.
   - wavesurfer v8's `load(objectURL)` fetches the object URL; the refusal
     leaves the player dead.
2. wavesurfer emits `ready` inside the load pipeline before the load promise
   resolves; a listener attached after `await load(...)` never fires, so
   `duration` stays `0`.
3. `domToBlob`/`domToPng` with the preview's CSS `width`/`height` exports at
   preview scale, not the design's real resolution.

## Fix shape

- Read image uploads with `FileReader.readAsDataURL` and build the preview
  `Image` from the `data:` URL; the exporter embeds it inline without a fetch.
- Decode audio blobs directly (`wavesurfer.loadBlob(new Blob([data]))`) and
  register `ready`/`error` listeners **before** awaiting the load.
- Export at real resolution: `scale = actualWidth / previewWidth` passed to
  `domToBlob` alongside the preview dimensions. Download through an attached
  anchor (`URL.createObjectURL(blob)` on a `document.body` child, click, remove,
  revoke after ~1 s).
- Add `:loading` on the export button, success/error toasts, and
  `log.error({ message, error: String(error) })` on the catch. Keep every
  changed function ≤ 5 branches and localize every UI string you touch.

## Proof

The e2e test must inspect the downloaded bytes, not just the download event:
PNG magic, full design dimensions (including a second aspect preset),
non-blank opacity, fixture background pixels > 0 and text-pixel count > 0.
For audio, assert `duration > 0` and that `currentTime` advances after Play.
Render the export route with `captureRouteAction()` into
`packages/doc/public/img/screenshots/<slug>/<action>.png`.
