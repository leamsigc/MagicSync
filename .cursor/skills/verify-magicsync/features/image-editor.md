# Image Editor / Design Studio

Route: `/tools/image-editor` (public free tool, signed-in users get saved designs).
Journey: `packages/site/tests/screenshots/journeys/image-editor-studio.ts`
(`SCREENSHOT_FEATURE=image-editor-studio pnpm screenshots:interactions`).

Routes owned elsewhere in this map: `/app/templates/images` is the **My Designs**
surface (same records, `type = 'IMAGES'`), and `/app/admin/design-assets` lists
rendered outputs.

## Sub-features (step IDs)

| Step | What it proves |
|------|----------------|
| `editor-studio-rail` | Header (Bulk generate) + new rail tabs mount after hydration |
| `editor-studio-templates` | Template library + JSON import panel |
| `editor-studio-variables` | `{name}` variables panel with counts/apply |
| `editor-studio-stock` | Pexels/Unsplash/video provider + search |
| `editor-studio-background` | Background tab: colors, Unsplash categories, gradient presets |
| `editor-studio-fonts` | Bundled families and font pairs |
| `editor-studio-timeline` | Page timing, layer animations, MP4 export control |
| `editor-studio-resize` | Size catalog renders and applies |
| `editor-studio-rulers` | Rulers overlay + horizontal guide visible |
| `editor-studio-designs` | Save / versions / brand kits / My designs |
| `editor-studio-timeline-strip` | Bottom video timeline opens |

## Behaviour contract

- Designs are `templates` rows (`type = 'IMAGES'`); `content` holds
  `{schema:'magicsync/image-editor@1', doc, meta, savedAt}`.
- The document is the single contract: editor ↔ storage ↔ server renderer ↔
  batch/MCP all consume the same JSON.
- Batch is rows-first (`rows[]` one image each; `values` is optional cartesian);
  `dynamic_fields_flat` (`fields__name__suffix`) wins over `dynamic_fields`.
- Rendered outputs are served from `/api/v1/image-editor/assets/:name`; signed
  `?expires&signature` links are validated when present.
- MCP exposes document CRUD only (fetch → mutate → update-design).

## Known gaps / not journey-covered

- Save/publish/delete/restore mutate stored data — manual QA.
- Server render/batch/MP4 correctness — covered by the API/MCP contract.
- Canvas gestures (drag, pinch) — fabric internals without stable DOM handles.
