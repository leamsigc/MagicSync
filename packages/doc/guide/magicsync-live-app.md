# MagicSync Live — Local-First Sports Production

**MagicSync Live turns the phones you already have into a coordinated live sports production crew.** One phone directs, another films as a camera, another keeps the score, and others run graphics, chat or the on-device AI assistant. A desktop Studio adds a single-screen live control room, an overlay creation studio and a library studio. Everything essential works offline and never depends on MagicSync cloud availability.

::: tip Available on Android, iOS, Linux, Windows and macOS
MagicSync Live is one Flutter app for Android and iOS phones and for Linux, Windows and macOS desktops. Local recording, scoring, graphics, replay and manual RTMP/RTMPS publishing work without any cloud connection; MagicSync cloud adds optional account-backed go-live, chat, sync and highlights.
:::

## What is MagicSync Live?

- **Phones as a crew:** use pocket phones as cameras, scorekeepers, graphics operators, chat operators or AI drivers — no switcher, capture card or extra gear.
- **Local-first:** sessions, match events, recordings, clips, teams, templates, destinations and settings survive restart. A match keeps running and scoring even when offline.
- **Broadcast-capable:** live Director with portrait and landscape editors, full-screen Program monitor, real camera control, switcher layouts, overlays/templates, instant replay and native recording.
- **Desktop Studio:** a three-tab control room (Live, Overlays, Library) that links phone cameras over the LAN and can be driven from a paired phone with a QR code and one-time role code.
- **Optional MagicSync cloud:** connect a business API key, pick a connected Facebook Page, go live to the returned RTMPS ingest and read view-only live chat with an app-native burned-in chat overlay.
- **Built-in AI and automation:** in-app Assistant, MCP server, desktop CLI, bundled skills and an on-device LFM3 AI driver phone.

![MagicSync Live home screen](/img/magicsync-live/home.png)

## Download and platform support

Tagged builds are published on [GitHub Releases](https://github.com/leamsigc/magicsync-livestream-app/releases); the CI workflow also uploads platform artifacts. Every target can be built from source with Flutter 3.47+ / Dart 3.13+.

| Platform | What you get | Download or build |
| --- | --- | --- |
| **Android** (Android 8.0+, API 26+) | Full mobile app: Director, camera operator, scorekeeper, graphics, templates, replay, native master recording, streaming, Library, Assistant and AI driver. | Install a release APK from [Releases](https://github.com/leamsigc/magicsync-livestream-app/releases) / the `magicsync-android-apk` artifact, or run `./system.sh build` (outputs `dist/MagicSync-Live-*.apk` and split APKs). |
| **iOS** (iOS 16.4+) | Native camera/media core and channel implementation in source, with the same Flutter UI and remote-control flow. Requires macOS + Xcode and a signing team. | On a Mac run `./system.sh build:ios` for an unsigned app bundle ZIP, or `./system.sh build:ipa` for a signed IPA. |
| **Linux** (x64 desktop) | Desktop Studio: Live control room, Overlays studio, Library, FFmpeg capture/publish, phone camera linking, control server and AI/MCP tooling. | Download the `magicsync-linux` artifact / release bundle, or run `./system.sh build:linux`; launch `build/linux/x64/release/bundle/magic_sync_live`. |
| **Windows** (Windows 10+ x64) | Desktop Studio with Live, Overlays and Library. Build with Visual Studio “Desktop development with C++”. | Download the `magicsync-windows` CI artifact, or on Windows run `flutter build windows --release` (`build/windows/x64/runner/Release/`). |
| **macOS** (macOS 12+) | Sandboxed native desktop Studio `.app` with camera, microphone and local-network permissions. | Download the `magicsync-macos` CI artifact, or on a Mac run `flutter build macos --release` (`build/macos/Build/Products/Release/MagicSync Live.app`). |

::: warning Distribution notes
Android release builds use the debug keystore in this MVP; signed store builds need production signing. iOS requires macOS/Xcode and an Apple signing team, and the iOS source has not been compiled in this Linux workspace. Windows and macOS runners are configured in CI but have not been smoke-tested on those hosts here.
:::

## Feature tour

### Setup, scoring and club administration

Create a match in a four-step wizard: pick the export and teams, choose the broadcast look (scoreboard theme, watermark, session images), run a real upload-speed probe for quality recommendations, and add cloud publication details. Ten sports have their own period labels, clock rules and scoring actions — football, basketball, American football, baseball, hockey, tennis, volleyball, cricket, rugby and a generic sport — including tennis serve/tiebreak, baseball ball/strike count and bases, and cricket ball-by-ball deliveries, overs and strike rotation.

Scoring is event-sourced: every goal, point, card, substitution, correction and undo is an append-only `MatchEvent`, committed atomically with the derived score. The clock stores an anchor so it keeps ticking while the UI is closed; startup recovery finalizes interrupted recordings. Clubs store logo, colors and venue; teams, sponsors, templates and destinations are reusable across productions.

| | |
| --- | --- |
| **Create production** — four-step wizard with sport icons, teams and broadcast look.<br>![Create production](/img/magicsync-live/create.png) | **Preflight** — devices, roles, destinations and readiness checks before going live.<br>![Preflight](/img/magicsync-live/preflight.png) |
| **Scorekeeper** — large score buttons, period/clock controls, timeline and undo.<br>![Scorekeeper](/img/magicsync-live/scoreboard.png) | **Teams and clubs** — reusable saved clubs with logos and venues.<br>![Teams and clubs](/img/magicsync-live/teams.png) |

### Live Director, multi-camera and switcher

The Director has a landscape studio editor (full-bleed feed, Camera/Scoreboard/Graphics/Announcements/Events/More rails and Quick Actions) and a portrait live view (source row, large record control, score card and controls sheet). The full-screen Program monitor shows the clean program output full-bleed. `CAM 01` is the local phone camera: the camera operator screen opens the real camera with tap-to-focus, torch, exposure, physical-angle lens switching, microphone toggle and local ISO MP4 recording. Switching to the Director or Live editor keeps the camera feed alive; one `cameraEngineProvider` owns the hardware for the session.

Add remote phones as cameras: a token-gated LAN JPEG proxy streams the phone camera to the desktop Studio (~640×360 at ~5 fps), and WebRTC publishes phone camera + microphone as `CAM 02`. Layouts include single, split, picture-in-picture and tactical views, with `ON AIR`/`TAKE` labels and honest fallbacks for demo sources. The desktop never opens its own camera.

| | |
| --- | --- |
| **Director — landscape** — full-bleed feed, rails, quick actions and score bug.<br>![Director landscape](/img/magicsync-live/director.png) | **Director — portrait** — one-handed live control with record, score and controls sheet.<br>![Director portrait](/img/magicsync-live/director_portrait.png) |
| **Camera operator** — real camera preview, lens/torch/focus controls and ISO recording.<br>![Camera operator](/img/magicsync-live/camera.png) | **Desktop Director** — wide layout with the live program surface always visible.<br>![Desktop Director](/img/magicsync-live/desktop_director.png) |

### Graphics, overlays, templates and instant replay

One-tap goal, save, substitution, period and announcement graphics air over the program. The overlay editor includes a lower-third composer and a desktop creation studio with canvas, layers, inspector, templates, undo/redo, safe-area guides and `16:9` / `9:16` / `1:1` canvases. The template library ships 77 named designs with previews, favorites, per-session content overrides (sponsor name/logo/URL, kicker, headline) and template motion.

Declarative overlay documents use a JSON Schema with validated example documents; text, dynamic text, scoreboard, lower third, watermark, announcement, sponsor, shapes, images, keyframes/animations, Lottie layers and sponsor/template video layers can burn into the native Android master as well as rendering in Flutter. Android-native instant replay keeps a 40-second frame ring and plays a replay takeover through an EGL H.264 encoder (video-only; live program audio continues), returning to live automatically.

| | |
| --- | --- |
| **Graphics** — one-tap goal/save/announcement graphics and overlay editor access.<br>![Graphics](/img/magicsync-live/graphics.png) | **Templates** — 77 broadcast designs with previews, favorites and per-session content.<br>![Templates](/img/magicsync-live/templates.png) |

### Recording, audio, Library and clips

On Android the native GL compositor records a 1080p30 H.264/AAC program master with the live camera, score bug, graphics, overlays and microphone audio burned in. It writes crash-safe MPEG-TS that is finalized/remuxed to MP4; a canvas recorder and MediaProjection fallback remain for unsupported paths. Raw camera ISO recording stays a separate Library file; concurrent ISO while sharing is supported (share-first).

Real selectable microphones are enumerated on Android and desktop PulseAudio, with gain, level/RMS metering and remote camera PCM audio routing. The Library plays native media in-app with a real scrubber and mute, creates event clips (trim, aspect and caption burn via FFmpeg/FFmpegKit), shares/saves to the gallery, queues resumable SHA-256 cloud uploads, and recovers orphaned camera/native files at startup.

The iOS media core — a vendored Moblin/HaishinKit engine and AVFoundation/CoreImage/ReplayKit channel implementation — lives in `ios/MagicSyncKit/` and `ios/Runner/`; Xcode compilation and device verification are still required on a Mac.

![Recording library](/img/magicsync-live/recording.png)

### Desktop Studio and phone remote control

The desktop Studio has three tabs: **Live** (sources, layouts, audio, score/clock/period/undo, events and graphics with final output always visible), **Overlays** (layer editor and templates) and **Library** (searchable grid, preview, metadata and actions). The desktop layout is forced on Linux, Windows and macOS with a 1440×900 default and 1200×760 minimum window; it never falls back to the phone shell.

The Studio advertises itself over mDNS and shows a token-gated **Control link** with a per-role one-time code and `magicsync://pair` QR. The phone's **Studio remote** scans the QR or finds the Studio on the LAN, exchanges the code once and drives ordered, idempotent, de-duplicated commands with acknowledgements, retries, a durable outbox and TLS certificate pinning. Roles — Producer, Scorekeeper, Graphics, Chat and AI Driver — are enforced server-side.

| | |
| --- | --- |
| **Desktop Studio — Live** — single-screen control room with sources, switcher, score and output.<br>![Desktop Studio Live](/img/magicsync-live/studio_live.png) | **Studio control link** — mDNS discovery, per-role tokens and QR pairing.<br>![Studio control link](/img/magicsync-live/studio_control.png) |
| **Studio pairing** — one-time code and QR for phone camera, score or graphics remote.<br>![Studio pairing](/img/magicsync-live/studio_pairing.png) | **Phone pairing** — invite a second phone as camera, scorekeeper, graphics, chat or AI driver.<br>![Pairing](/img/magicsync-live/pairing.png) |

### Streaming, network health and recovery

The destination manager supports manual RTMP/RTMPS and platform presets; stream keys stay in secure storage. The desktop Studio publishes a clean program feed through FFmpeg with per-destination health and retry. On Android the native GL fan-out and canvas MJPEG→RTMP plus microphone PCM→AAC paths were device-verified against local ingests. Real TCP ingest probes, configured bitrate and publisher state feed network diagnostics and the recovery timeline; segment buffering, reconnect/catch-up and per-destination outage history protect the show while the local master recording is never blocked by a failed destination.

### MagicSync cloud integration

MagicSync cloud is **optional and off by default**. In **Settings → MagicSync cloud**, enter your MagicSync API key (created in the MagicSync web app under **App → Keys**) and keep the default base URL `https://magicsync.dev/` unless self-hosting, then tap **Test connection**. The key is stored in the platform secure store and sent as `x-api-key`; it is never committed or logged. An in-app guided **How to connect** tour is available in English and Spanish.

When connected, **Go live** gathers the connected Facebook Pages from `GET /api/v1/live/accounts?platform=facebook`, asks for a title and optional description, creates a cloud live session and Facebook destination, publishes to the returned RTMPS ingest, and marks the session `/start` and `/end`. If no Page is connected, the sheet keeps **Use manual destinations** one tap away. If the cloud is unreachable the app skips the cloud target and continues local streaming.

Cloud live chat is ingested over SSE (view-only, reconnecting and de-duplicating by message id). A second phone can join as **Chat** to show the feed and toggle the app-native chat overlay, which burns recent comments into the program and native master. An OBS overlay URL from the cloud is optional. The app also includes resumable cloud uploads, cloud media library download, account/match/event sync and an AI highlights upload worker.

::: tip Cloud API reference
MagicSync cloud live sessions, destinations (Facebook, YouTube, TikTok limitation and custom RTMPS), unified chat SSE and overlay endpoints are documented in [Live Streaming & Unified Chat](/guide/live-streaming). Platform permissions are covered in [Facebook & Instagram Setup](/guide/facebook-instagram-integration) and [Platform Keys](/guide/platform-keys).
:::

### AI Assistant, MCP server, CLI and on-device AI driver

One action registry exposes 56 actions with JSON Schemas, role scopes, destructive flags, approval gates and an append-only redacted JSONL audit log. The desktop app serves MCP Streamable HTTP on loopback `http://127.0.0.1:47840/mcp` with a generated bearer token; mobile exposes a foreground-only LAN gateway with per-role listeners, TLS pins and pairing-link discovery. Every MCP tool call runs through the same action executor and role checks.

The in-app **Assistant** is a ChatGPT-style panel reachable from Home and Director Controls, with persistent chat history, New chat, status pills, a tools sheet and an app-wide approval host. The **AI driver phone** joins from the crew sheet and runs an on-device LFM3-1.7B Q4_K_M GGUF model through the local MIT `llama_flutter_android` fork (explicit license acceptance, cached model, size and SHA-256 verification, up to eight tool steps, approval for destructive actions). A pure-Dart desktop CLI (`bin/magicsync.dart`) and stdio bridge (`bin/magicsync_stdio.dart`) expose the same tools to terminals and editors, including an offline read-only mode against the local Hive store. Six bundled skills — `magicsync-app`, `overlay-authoring`, `overlay-scoreboard`, `overlay-lower-third`, `live-director` and `stream-operator` — are served as MCP resources and prompts.

### Experience, themes and localization

Dark-first floodlit branding (`#C8F24E` lime on `#0A0C0A`) with a daylight theme, bundled Inter and JetBrains Mono fonts for offline use, English/Spanish ARB localization, structured logs, diagnostics, tutorial shorts and a 60-second product tour. Controls use 44 px touch targets, semantics and contrast checks; hardware TalkBack/VoiceOver passes remain external.

| | |
| --- | --- |
| **Welcome tour** — explains the phone-crew model in 60 seconds.<br>![Welcome tour](/img/magicsync-live/welcome.png) | **Settings** — theme, production defaults, audio, cloud, diagnostics and tour.<br>![Settings](/img/magicsync-live/settings.png) |
| **Dark home** — dark-first theme with the octopus/camera brand mark.<br>![Dark home](/img/magicsync-live/home_dark.png) | **Android emulator** — Director output with software rendering (Impeller disabled on SwiftShader).<br>![Emulator Director](/img/magicsync-live/emulator_director.png) |

## Get started from source

Requirements: Flutter **3.47+** (CI pins 3.47.7) and Dart **^3.13.5**.

```bash
./system.sh dev 55171FDAP001G9   # hot reload on a connected Android device
./system.sh dev:linux            # run the desktop Studio on Linux
./system.sh build:linux          # release desktop Studio bundle
./system.sh build                # Android bundle, split APKs and dist/ live APKs
./system.sh build:ios            # macOS + Xcode: unsigned iOS app bundle
./system.sh build:ipa            # macOS + Xcode + signing: signed iOS IPA
./system.sh test                 # unit and widget test suite
./system.sh analyze
```

Or use Flutter directly:

```bash
flutter pub get
flutter run
```

Storage adapters: SQLite/SQLCipher via `local_first_sqlite_storage` on Android/iOS/macOS; Hive via `local_first_hive_storage` on Linux/Windows development and tests. Recordings, clips and masters stay as files referenced by manifests — video bytes never enter the database.

## Platform status and external requirements

- **Verified in the Linux workspace:** `flutter analyze` clean, `flutter test --no-pub` **1999 passed / 46 skipped**, Android debug APK build succeeds, Linux release Studio build succeeds, Android Kotlin unit tests pass. Android device evidence covers camera switching, native recording, RTMP/RTMPS ingest, chat overlay burn and cloud go-live mock flows.
- **Requires macOS/Xcode:** iOS app/IPA build and device run, macOS `.app` build, Swift package resolution and App Store signing.
- **Requires Windows host:** Windows release build and runtime smoke test (Visual Studio C++ workload).
- **External credentials:** a real MagicSync account/API key and deployed cloud endpoint for production cloud go-live/chat; Facebook Page permissions (`publish_video`, `pages_read_engagement`) plus Meta app review; YouTube OAuth/Google review for real publishing; TURN/MediaMTX host for an internet two-device run.
- **Distribution:** Android release builds use the debug keystore in this MVP; production distribution needs signing. Bundled ball-tracking models have an AGPL-3.0 licensing decision pending before distribution.
- **Accessibility:** static semantics/contrast/touch-target checks pass; TalkBack and VoiceOver hardware passes remain external.

## Related documentation

- [Live Streaming & Unified Chat](/guide/live-streaming) — MagicSync cloud API, platform permissions and unified chat relay.
- [MCP Server](/guide/mcp) — connect external AI clients to MagicSync.
- [MagicSync Live GitHub repository](https://github.com/leamsigc/magicsync-livestream-app) — source, issues and release artifacts.
