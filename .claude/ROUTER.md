---
name: router
description: Session bootstrap and navigation hub. Read at the start of every session before any task. Contains project state, routing table, and behavioural contract.
edges:
  - target: context/architecture.md
    condition: when working on system design, integrations, or understanding how components connect
  - target: context/stack.md
    condition: when working with specific technologies, libraries, or making tech decisions
  - target: context/conventions.md
    condition: when writing new code, reviewing code, or unsure about project patterns
  - target: context/decisions.md
    condition: when making architectural choices or understanding why something is built a certain way
  - target: context/setup.md
    condition: when setting up the dev environment or running the project for the first time
  - target: patterns/INDEX.md
    condition: when starting a task — check the pattern index for a matching pattern file
last_updated: 2026-09-13
---

# Session Bootstrap

If you haven't already read `AGENTS.md`, read it now — it contains the project identity, non-negotiables, and commands.

Then read this file fully before doing anything else in this session.

## Current Project State

**Working:**
- User authentication with Better Auth- Social media platform connections (Facebook, Twitter/X, Instagram, Bluesky, LinkedIn, TikTok, YouTube, Threads, Reddit, Dribbble, WordPress)
- Post creation with multi-platform targeting
- Post scheduling with time-time triggers
- Asset/media management
- Basic dashboard with metrics
- **Business-owner-first UI** — grouped sidebar (Daily/Content/Setup), Getting Started onboarding checklist, dashboard quick actions. See `.aiContext/UI-SIMPLIFICATION.md` and `patterns/business-onboarding-ux.md`
- **Content board restyle, merged profile, billing layer, Snapchat (2026-10-16)** — content cards are task cards (chips, board code, priority, relative date, avatar, context menu); `/app/account` is gone and `/app/profile` is the single profile+account view; `packages/billing` (`BaseBilling`) plus `/app/billing` (Plan/Payment/Invoices) backed by the better-auth Stripe plugin (env-gated: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_TEAM`, `STRIPE_PRICE_BUSINESS`; migration `0012` adds `subscription` + `stripe_customer_id`); Snapchat is an inline `genericOAuth` provider with a `SnapchatPlugin` (Marketing API) and a dev-key guide. See `guide/content-board-profile-billing.md` and `guide/snapchat-integration.md` in `packages/doc`.
- Nuxt Content for blog pages
- **dev-null.sh promo video (2026-10-20)** — a 47 s motion design clip for the new dev-null.sh connection, rendered from a deterministic HTML scene (`packages/site/motion/devnull-promo/`: `scene.html` + Playwright→ffmpeg capture + synthesised audio) and published to `packages/doc/public/video/`. No video editor, no screen recording — every frame is a paused Web Animation driven by `window.__seek(ms)`. See `guide/devnull-promo-video.md` in `packages/doc`, the `motion-design-video` skill, and `patterns/motion-design-video.md`.
- **Agentic RAG Layer** — Chat, document ingestion, hybrid search, tools, sub-Agents
- **Goal skills are file-based** — `packages/agent/server/flue/skills.ts` is the single Flue skill registry backed by Agent Skills `SKILL.md` files; legacy goal persistence/context helpers remain under `server/agentic/`, while new orchestration enters through `runCapability`. The chat page has a goal runner (start/progress/approve-cancel via `/api/v1/agent/goals/*`), a pi session picker (`/api/v1/agent/sessions`), and `capabilities` is the single discovery endpoint.
- **Nuxt-native agent platform (migration complete)** — `packages/agent` (`@local-monorepo/agent`, `BaseAgent`) runs the pi SDK in-process: `pi-runtime.ts` model runtime with in-memory credentials/models + deployment `server/agent/models.json`, hermetic SSE stub test seam; chat SSE + tools (board/content/research/media/delivery/skills), content board kanban at `/app/business/[id]/content`, content chain + trend scan workflows, Turso vector RAG, yt-dlp ingestion, pi-native LLM config routes. Python backend removed; optional user-configured tool backends (ScrapeGraphAI default scraper + Python tools sidecar) live in AI settings. Flue migration T01–T24 is complete (`MagicSyncAgent` + capabilities via `runCapability`; `ai.call` evlog telemetry with ALS correlation + per-call `agent_runs` rows; raw model escape hatch deleted; pipeline routes on one dispatch table; chat RunCard + sections live; four specialist subagents + one Flue skill set live; slices A+B pass; interfaces converged; small-model budgets enforced; approval gates live; plain-language chat surface with advanced controls hidden by default; dead code/deps removed; DB finalized with 0 PII tables; documentation and extensibility guide complete). Final report and limitations are recorded at PRD §19. Plan/patterns: `.aiContext/PRD-FLUE-AGENT-MIGRATION.md`, `patterns/flue-agent-layer.md`, and `patterns/agent-capability-extensibility.md`.
- **Migration follow-ups** — Scheduler `/api/v1/ai/*` routes and two feature-package AI routes still use their own prompt helpers pending capability-layer `temperature`/`generateObject` parity; Flue conversation persistence remains in-memory; repository lint is blocked by the installed TypeScript 7.0/typescript-eslint incompatibility. These are explicitly recorded as non-blocking limitations in PRD §19 item 24 and are not open T01–T24 tasks. A follow-up wave that removes the remaining direct `@earendil-works/pi-*` imports (tools, chat runner, subagents) and moves the chat frontend onto `@flue/sdk` is planned in `.aiContext/PRD-FLUE-RUNTIME-CONVERGENCE.md` (T25–T33, not started; T25/T26 are stop gates).
- **Auto-Repost** — Same-platform repost scheduling (rules per post, `repost:process` every 15m, `/app/posts/auto-repost` UI)
- **Image editor (Figma-style)** — `/tools/image-editor` redesigned: top bar with AI status badge, left tool rail + panels, dotted stage with AI progress pill, right properties for all plugins (arrange/align/transform/text/fill/stroke/shadow/filters/canvas/AI). Bg-removal worker race fixed (`run()` awaits model load). See `patterns/figma-editor-refresh.md`
- **Calendar is Nuxt UI, not FullCalendar** — `/app/calendar/[view]/[date]` (day/week/month, seeded + shareable) replaced the FullCalendar embed. FullCalendar is fully removed from the repo. The generic Apple-style grid lives in `packages/ui/app/components/calendar/` (`BaseCalendar*`); post wiring and the 21 per-platform 1:1 previews live in `packages/scheduler`. Sidebar "calendars" are businesses (deterministic unpersisted color), events are cross-business, and dragging a pending post reschedules it via `PATCH /api/v1/posts/[id]/schedule`. See `.aiContext/PRD-CALENDAR-NUXT-UI.md`, `patterns/calendar-nuxt-ui-port.md`, `patterns/purge-dependency.md`
- **Calendar port (W0 done)** — `.aiContext/PRD-CALENDAR-NUXT-UI.md` W0 purged FullCalendar's CSS bridge and its four unused packages/catalog pins, and ported the glass (`@utility glass-material`, `--glass-*`, `--control-bg`, `--well-bg`, `--overlay-blur`) and `::view-transition-*` theme into `packages/ui/app/assets/css/main.css`, with `experimental.viewTransition` on the site and `--ui-radius` merged to `0.5rem`. `ScheduleCalendar.vue` still imports the four remaining `@fullcalendar/*` packages and is deleted in W7
- **API & navigation performance (2026-10-24)** — every `/api/v1/*` request now resolves the Better Auth session **once** (`packages/auth/server/utils/request-session.ts`, memoized on the H3 event) instead of three times, `session.cookieCache` is enabled (60s), client route middleware trusts the SSR-hydrated session instead of fetching on every navigation, and duplicate post-list requests are collapsed. See `guide/api-session-performance.md`.
- **Security hardening (2026-10-24)** — full audit + fixes: `safeFetch` (pinned IP, re-validated redirects, absolute deadline) replaces every raw fetch on request-derived URLs; Google-review HTML is escaped and served under a sandbox CSP; social tokens are ciphertext-only with read-boundary hydration + a `tokens:encrypt` normalisation task (plaintext **and** double-encrypted rows); deny-by-default `/api` gate; per-bucket rate limiting with forwarding headers stripped unless `NUXT_TRUST_PROXY=1`; security headers + CSP; non-root container via `su-exec` entrypoint; upload allowlist + size caps; `allowDifferentEmails: false`; PKCE everywhere. IPv4-mapped IPv6/NAT64/6to4 addresses are decoded, not prefix-matched. `pnpm audit --prod` 25 → 3 documented advisories. See `patterns/ssrf-safe-outbound-fetch.md`.
- **YouTube metadata + partial retry (2026-10-24)** — YouTube uploads derive a title/tags from the post content when `platformSettings` is absent (`packages/db/server/utils/youtube-metadata.ts`), the API-key post route accepts `platformSettings`, `postService.update()` preserves already-published `platform_posts` rows, and the publish trigger skips non-pending rows so a retry only re-sends the failed platform. See `guide/youtube-metadata-and-partial-retry.md`.
- **Asset storage, S3-compatible driver & deploy fixes (2026-12-18)** — `nuxt-file-storage` removed (its injected globals vanished in Nitro production and crashed CSV/Pexels uploads); every asset write/read/delete and social-publish read goes through `AssetBlobStore` (`put/get/delete`) with local mount as default and optional S3-compatible env config (S3/R2/MinIO/B2). Prerender skips production env checks, Docker defaults `DB_MIGRATE_ON_BOOT=1`, CSV image download failures abort the import, Pexels/Drive/Canva carry `businessId`, and Image Editor deep links resolve the asset URL. See `guide/asset-storage-and-csv-import-fixes.md` and `patterns/asset-blob-store.md`.

## Session Commands

| Command | Description |
|---------|-------------|
| `/onboard` | Scan codebase, read key files, provide project summary |
| `/build <plan>` | Execute a saved plan from `.agent/plans/` |
| `/tdd` | Run TDD workflow for feature development |

## Routing Table

Load the relevant file based on the current task. Always load `context/architecture.md` first if not already in context this session.

| Task type | Load |
|-----------|------|
| Understanding how the system works | `context/architecture.md` |
| Working with a specific technology | `context/stack.md` |
| Writing or reviewing code | `context/conventions.md` |
| Following project conventions | `RULES.md` |
| Ui changes need to follow the Design | `./../.aiContext/DESIGN.md` |
| Making a design decision | `context/decisions.md` |
| Setting up or running the project | `context/setup.md` |
| Any specific task | Check `patterns/INDEX.md` for a matching pattern |
| Use the progress file | Check `./../.aiContext/PROGRESS.md` for the current task progress |

## Behavioural Contract

For every task, follow this loop:

1. **CONTEXT** — Load the relevant context file(s) from the routing table above. Check `patterns/INDEX.md` for a matching pattern. If one exists, follow it. Narrate what you load: "Loading architecture context..."
2. **BUILD** — Do the work. If a pattern exists, follow its Steps. If you are about to deviate from an established pattern, say so before writing any code — state the deviation and why.
3. **VERIFY** — Load `context/conventions.md` and run the Verify Checklist item by item. State each item and whether the output passes. Do not summarise — enumerate explicitly.
4. **DEBUG** — If verification fails or something breaks, check `patterns/INDEX.md` for a debug pattern. Follow it. Fix the issue and re-run VERIFY.
5. **GROW** — After completing the task:
   - If no pattern exists for this task type, create one in `patterns/` using the format in `patterns/README.md`. Add it to `patterns/INDEX.md`. Flag it: "Created `patterns/<name>.md` from this session."
   - If a pattern exists but you deviated from it or discovered a new gotcha, update it with what you learned.
   - If any `context/` file is now out of date because of this work, update it surgically — do not rewrite entire files.
   - Update the "Current Project State" section above if the work was significant.

