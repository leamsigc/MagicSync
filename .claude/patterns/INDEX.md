# Pattern Index

Lookup table for all pattern files in this directory. Check here before starting any task — if a pattern exists, follow it.

| Pattern | Use when |
|---------|----------|
| [agentic-goal-layer.md](agentic-goal-layer.md) | Legacy goal-layer reference; use `flue-agent-layer.md` and `agent-capability-extensibility.md` for new capability work |
| [add-endpoint.md](add-endpoint.md) | Adding a new API endpoint to a layer package |
| [add-service.md](add-service.md) | Adding a new service class in the db package |
| [add-page.md](add-page.md) | Adding a new page in a layer package |
| [business-onboarding-ux.md](business-onboarding-ux.md) | Placing features in the business-owner navigation, setup checklists, dashboard quick actions |
| [debug-api.md](debug-api.md) | Debugging API endpoint failures |
| [social-media.md](social-media.md) | Working with social media platform integrations |
| [add-mcp-tool.md](add-mcp-tool.md) | Exposing a service operation as an MCP tool |
| [db-migration-squash.md](db-migration-squash.md) | Squashing unpushed Drizzle migrations into one clean migration |
| [media-gallery.md](media-gallery.md) | Paginated asset gallery with infinite scroll + large-file (multipart) uploads |
| [scaled-stage-preview.md](scaled-stage-preview.md) | Fixed target-resolution rendering + scaled-down in-app previews (TVs, OG images) with inline-style HTML output |
| [admin-data-views.md](admin-data-views.md) | Admin CRUD views (users, businesses, integrations, audit log) — borderless cards, Nuxt UI tables, service-backed endpoints |
| [docker-build.md](docker-build.md) | Docker/CI image build failures — pnpm @pnpm/exe verification, musl native deps, pnpm version pinning |
| [security-audit.md](security-audit.md) | Full-stack security audit — SQLi, path traversal, SSRF, IDOR, secrets, infra; produces SECURITY_REPORT.html |
| [ssrf-safe-outbound-fetch.md](ssrf-safe-outbound-fetch.md) | Server-side fetches of request-derived URLs — pinned-IP `safeFetch`, manual redirect validation, byte caps, local-LLM allowlist |
| [public-tool-dual-storage.md](public-tool-dual-storage.md) | Public tools where guests save locally (IndexedDB) and users save to db, plus public share-slug viewer pages |
| [shared-tool-registry.md](shared-tool-registry.md) | Adding/registering tools in the unified registry (`packages/ui/app/utils/toolRegistry.ts`) and rendering them in `/tools` + `/app/toolbox` |
| [tool-workflow-bridge.md](tool-workflow-bridge.md) | Saving tool output as an asset (BaseSaveAssetModal) and handing it to the post composer via sessionStorage keys |
| [platform-thread-formatting.md](platform-thread-formatting.md) | Splitting long posts into per-platform threads (threadSplitter, platform overrides, comment length validation) |
| [ai-extraction-streaming.md](ai-extraction-streaming.md) | Long-running AI extraction endpoints — NDJSON progress streaming, parallel generateObject calls, backend-driven loaders |
| [theme-tokens.md](theme-tokens.md) | Fixing UI that breaks in light/dark mode — hardcoded colors → Nuxt UI semantic tokens |
| [color-mode-assets.md](color-mode-assets.md) | Hydration attribute mismatch from color-mode-driven `src`/attributes — render both light/dark variants and let CSS choose |
| [dev-hints-triage.md](dev-hints-triage.md) | `@nuxt/hints` console noise (`hints:hydration`, `htmlValidate`, `lazyLoad`) — real hydration/markup bugs vs. dev-only diagnostics |
| [tool-control-bar.md](tool-control-bar.md) | Camera-style bottom control bar for tools (`/tools/*`) — segmented mode, scrubbable dials, icon cluster popovers, yellow primary pill |
| [figma-editor-refresh.md](figma-editor-refresh.md) | Figma-style refresh of a `/tools/*` canvas editor — top bar, icon rail, stage, properties panel with tokens, i18n, AI worker UX |
| [carousel-deck-templates.md](carousel-deck-templates.md) | Carousel deck templates (palette/font/pattern per deck), multi-image slide layouts, and the all-pages template gallery |
| [browser-video-export-audio-mux.md](browser-video-export-audio-mux.md) | In-browser MP4 export that mixes background audio + source audio (mediabunny two-pass re-mux) and burns time-based subtitle cues |
| [csp-safe-media-export.md](csp-safe-media-export.md) | Browser media export/playback fails only in-app — CSP blocks `blob:` fetches in modern-screenshot/wavesurfer; data-URL uploads, direct blob decode, full-resolution export proof |
| [fullcalendar-nuxt.md](fullcalendar-nuxt.md) | DEPRECATED — FullCalendar is being purged; kept as crash-workaround history only |
| [calendar-nuxt-ui-port.md](calendar-nuxt-ui-port.md) | The Apple-style Nuxt UI post calendar — grid in `ui`, post wiring in `scheduler`, and the hooks that bite |
| [purge-dependency.md](purge-dependency.md) | Removing a dependency monorepo-wide — prove unused, delete package + catalog + sidecar CSS, sync the lockfile |
| [dependency-upgrade.md](dependency-upgrade.md) | Major-version upgrade of a framework/module — manifest as spec, catalog family bump, override duplicate-version guards, boot to verify |
| [seo-og.md](seo-og.md) | Fixing Open Graph / link previews on Nuxt Content + nuxt-og-image pages |
| [entitydetails-kv.md](entitydetails-kv.md) | Storing a feature in `entity_details` KV rows with zero migrations |
| [safe-build.md](safe-build.md) | Building the site without freezing the machine — heap caps, concurrency limits |
| [auth-session-lifecycle.md](auth-session-lifecycle.md) | better-auth session lifecycle — $sessionSignal listeners, fetchSession, logout without get-session floods |
| [request-scoped-auth-cache.md](request-scoped-auth-cache.md) | Slow authenticated APIs / navigation hangs — one session lookup per request, cookie cache, non-blocking client middleware |
| [partial-publish-retry.md](partial-publish-retry.md) | Partial multi-platform failure — retry only failed rows, preserve published rows, derive platform metadata |
| [route-screenshots.md](route-screenshots.md) | Capturing route/action screenshots as visual evidence — folder per route, file per action, replace on re-run, full-route sweep |
| [e2e-verification-drive.md](e2e-verification-drive.md) | Proving a surface with a serial `verify-*.spec.ts` drive — coverage map first, authHeaders cookies trap, second-view proofs, failure triage to a side |
| [ssr-safe-state.md](ssr-safe-state.md) | SSR-safe state — no module-scope ref/reactive for request-varying data, useState only |
| [client-only-node-builtins.md](client-only-node-builtins.md) | Client-bundle 500s from Node builtins (`events`, `buffer`, `path`) imported in `app/` code |
| [playwright-golden-oracles.md](playwright-golden-oracles.md) | Deterministic screenshot goldens — dev-overlay suppression, motion settle, dark-mode forcing |
| [modal-picker.md](modal-picker.md) | UModal select-list + options + confirm POST with loading/toast/i18n feedback |
| [write-prd.md](write-prd.md) | Writing implementation-ready master and feature PRDs with dependency tracking |
| [credential-envelope.md](credential-envelope.md) | Removing plaintext/base64 credential assumptions — AES-256-GCM envelopes, fail-closed reads, Node/Python parity |
| [pi-agent-layer.md](pi-agent-layer.md) | Scaffolding a Nuxt layer package (`packages/agent`) and integrating the pi SDK in-process with a hermetic SSE stub test seam |
| [flue-agent-layer.md](flue-agent-layer.md) | Flue runtime in the agent layer — boot singleton, per-run provider injection, Valibot agent tools, per-agent tool mounts + allowlist guard, observe() telemetry, pi version pinning (authored from the T04 spike, tools/mounts from T28) |
| [agent-capability-extensibility.md](agent-capability-extensibility.md) | Extending the Flue capability registry, pipeline dispatch table, and AI-call telemetry without creating a second orchestration path |
| [tool-backend-settings.md](tool-backend-settings.md) | User-configurable external tool backends (ScrapeGraphAI, Python tools service) with encrypted secrets, test routes, and agent proxy tools |
| [web-grounded-research.md](web-grounded-research.md) | Grounding a board action in live web evidence — LLM brief, SSRF-safe scrape, synthesis, persist to brief |
| [board-stage-agents.md](board-stage-agents.md) | Wiring content-board column drops to agent runs (research on drop, generate on drop) |
| [port-not-ported.md](port-not-ported.md) | Replacing a NOT_PORTED 501 stub with a native Nuxt implementation |
| [nuxt-ui-chat.md](nuxt-ui-chat.md) | Migrating a bespoke chat UI onto the Nuxt UI chat kit while keeping a custom streaming backend |
| [chat-history-replay.md](chat-history-replay.md) | Persisting and replaying complete user, assistant, reasoning, tool, and run lifecycle history |
| [harness-intent-routing.md](harness-intent-routing.md) | Server-side intent gates that narrow tools and bound single-workflow agent runs |
| [output-action-cards.md](output-action-cards.md) | Quiet operator result cards with canonical visual outputs and output-specific actions |
| [evlog-observability.md](evlog-observability.md) | Wiring evlog request logging, AI SDK telemetry, Better Auth identity, and dual-write audits |
| [layer-restructure.md](layer-restructure.md) | Moving pages to the site composition root, promoting layer components, and keeping feature layers library-only |
| [llm-json-robustness.md](llm-json-robustness.md) | Parsing small-model JSON output — fence stripping, balanced-brace scan, trailing-comma repair, key aliases, one repair retry |
| [operator-console-surface.md](operator-console-surface.md) | Building the operator console — chat as the control surface, approvals queue + activity feed, plain-language rules for agent_runs and approval routes |
| [business-scoped-data-refresh.md](business-scoped-data-refresh.md) | Reloading business-scoped view data on BusinessSwitcher change — watch `business:id`, reuse the view loader, reset pagination/selections, guard in-flight responses |
| [master-detail-feed.md](master-detail-feed.md) | Inbox-style master-detail view — filterable list + a shared detail pane reused by the detail route |
| [directory-views.md](directory-views.md) | Collection pages with Grid / List / Table views, one shared toolbar and one derived-metrics helper |
| [dashboard-sidebar-collapse.md](dashboard-sidebar-collapse.md) | Nuxt UI dashboard sidebar collapse/expand control — mobile drawer toggle vs desktop collapse toggle |
| [business-team-members.md](business-team-members.md) | Business team members + invitations on the better-auth organization plugin, with the owner/member-only role policy |
| [motion-design-video.md](motion-design-video.md) | Producing a deterministic motion-design MP4 — HTML/WAAPI scene, Playwright frame capture piped to ffmpeg, synthesised audio bed |
| [asset-blob-store.md](asset-blob-store.md) | Production-only Nuxt/Nitro asset failures, prerender env guards, and local/S3-compatible `AssetBlobStore` wiring |
