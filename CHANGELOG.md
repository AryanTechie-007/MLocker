# Changelog

All notable changes to Media Locker (MLocker) are documented here.

## [6.3.0] — 2026-12-29 — *Library-Sized 180×270 Graph Poster Nodes & All Titles Visible*
- **Exact Library Poster Size (`180×270` px, 2:3 ratio):** Scaled every media node in `LibraryGraphView.tsx` to match the desktop Library poster card dimensions (`minmax(175px, 1fr)` at `aspect-ratio: 2/3` ≈ **`180×270` px**), switched poster loading to `eager` so off-origin posters render immediately while zoomed out, expanded hub pills (`20–24px`) and title pills (`15px`), and used a `1×1 overflow-visible` SVG edge layer to avoid massive bitmap allocations on large worlds.
- **Opens at True 100% Scale with All Titles Shown:** Defaulted the initial camera (and **Reset**) to **`100%` zoom** centered on the densest hub so you immediately see full Library-sized drifting posters with **`Labels: All`** enabled by default — while keeping **Fit All (`0`)** (`minZoom = 0.05`) to frame every node across the expanded `285,000 px²/node` world canvas (`20,000×13,000` cap).
- **Android Parity (`LibraryGraphEngine.kt`, `ExploreScreen.kt`):** Increased Android world spacing (`88,000 px²/node`, `minSep` up to `240f`), enlarged node radii (`38f`/`42f`/`28f`), opened at `1.0f` default scale with labels visible, and bumped to `6.3.0` (`versionCode = 67`).

## [6.2.0] — 2026-12-29 — *Living Library Graph, Full Node View & Larger Posters*
- **Show Every Node Directly (`api/graph`, `library-graph.ts`, `LibraryGraphView.tsx`, `ExploreScreen.kt`):** Defaulted the graph view to **All nodes** with **Tags** enabled by default and removed the silent `120`-node / `300`-node / Android `40`-title caps so every node in the library appears immediately on load (`maxNodes` remains validated `10..2000` when explicitly passed).
- **Larger Posters & Expanded Breathing Room:** Increased media poster cards from `52×74` to **`92×130` px** (with larger `68×96` Node Inspector previews, bolder hub pills, and matching Android node radii with soft glow halos), scaling `computeGraphWorldSize` (`138,000 px²/node`) and box-aware collision extents so big posters keep wide open free space even while moving.
- **Aesthetic Continuous Motion & Mouse-Responsive Physics:** Added a 60fps zero-React-re-render `requestAnimationFrame` physics loop with gentle deterministic Lissajous orbital drift, cursor-tracking ambient nebula glow, magnetic cursor-wake ripple, elastic node dragging with coupled edge tethers, subtle hover stabilization so moving cards remain easy to click, and a **`Live` / `Paused`** toggle (`Space` shortcut). Android adds matching `withFrameNanos` orbital drift and a `Live`/`Paused` chip. Android bumped to `6.2.0` (`versionCode = 66`).

## [6.1.0] — 2026-12-29 — *Library Graph Full Screen, Spacious Layout & Smooth Pan/Zoom*
- **Full Screen Observatory Mode (`LibraryGraphView.tsx` / `ExploreScreen.kt`):** Added a **Full Screen** view button (plus floating top-right canvas button, **`F`** shortcut, **`Esc`** exit, and native Fullscreen API with seamless viewport fallback) featuring a compact floating HUD bar and collapsible Node Inspector drawer. Android adds a matching edge-to-edge full-screen `Dialog` in `LibraryGraphCard`.
- **De-Cluttered Spacious Constellation Layout (`library-graph.ts` / `LibraryGraphEngine.kt`):** Added dynamic node-count-scaled virtual world sizing (`computeGraphWorldSize`) with generous free space (`Spacing: Cozy / Airy / Vast`, defaulting to **Airy**), golden-angle community-seeded hubs, `Float64Array` force simulation with degree-normalized springs (eliminating hub hairballs), uniform canvas-fill scaling, and box-aware collision resolution so even 160–250 node graphs have wide open breathing room with zero card overlap. Android adds matching `constellationLayout`.
- **60fps GPU-Composited Rendering & Zoom-Adaptive Labels:** Replaced per-frame SVG `<clipPath>` / React re-render pan-zoom with `requestAnimationFrame`-driven `translate3d`/`scale` transforms, cursor-centered wheel zoom & pinch-to-zoom, batched single-`<path>` resting edges, memoized HTML poster cards (`loading="lazy" decoding="async"`), `ResizeObserver` auto-fit, double-click/inspector smooth focus fly-to, and zoom-adaptive title labels (`Labels: Auto / Hover / All`). Android adds interactive drag/pinch-zoom/tap `Canvas` with zoom-adaptive labels. Android bumped to `6.1.0` (`versionCode = 65`).

## [6.0.2] — 2026-12-29 — *Library Graph Hub Budgeting & Widescreen Framing*
- **Fixed Missing Hub Connections on 60+ Title Libraries (`library-graph.ts` / `ExploreScreen.kt`):** Reserved hub budget slots inside `filterLibraryGraph` (and Android's `LibraryGraphCard`) so genres, franchises, collections, releases, journal notes, and tags are never starved out when `maxNodes = 60` on larger libraries (fixing `0 genres / 0 edges` → `8 genres / 92 edges` in 80-title simulation).
- **Widescreen Constellation Framing & Label Trim:** Added elliptical aspect ratio scaling in `computeGraphLayout` so connected constellations use the full `1200×760` black canvas cleanly with shorter pill labels on dense graphs. Android bumped to `6.0.2` (`versionCode = 64`).

## [6.0.1] — 2026-12-29 — *Library Graph Constellation Redesign & Poster Nodes*
- **Fixed Wall-Clamping Layout Bug (`library-graph.ts`):** Replaced the repulsive force loop that pinned unconnected nodes against canvas borders with a deterministic connected-component constellation + starfield grid + collision-resolution layout so posters and hubs always spread cleanly in 2D.
- **Constant Deep Black Observatory Canvas & Title Posters (`LibraryGraphView.tsx`):** Gave the `/graph` canvas and Node Inspector a constant opaque black background (`#050608` / `#0a0c12`) with a subtle dot grid so links and labels stay crisp over any wallpaper or glassmorphism slider; rendered offline-cached title posters (`/api/posters?url=...` with monogram fallback) inside rounded media nodes with status-colored rings, dark-backed pill labels, hover link previews, and poster previews inside the Node Inspector.
- **Android Companion Parity:** Updated `LibraryGraphCard` in `ExploreScreen.kt` to use the same constant solid black (`#050608`) canvas with a subtle constellation dot grid and poster thumbnail in the selected Node Inspector; bumped to `6.0.1` (`versionCode = 63`).

## [6.0.0] — 2026-12-28 — *Balanced Settings Layout*
- **Balanced Settings Grid (`src/app/settings/page.tsx`):** Moved **Duplicate Merge** into the left column opposite **Metadata Refresh Manager** on the right, and spanned **Diagnostics** horizontally across the full bottom width as the final tile so both columns align cleanly. Android stays on its single-column scrollable settings layout and bumps to `6.0.0` (`versionCode = 62`) for unified multi-platform parity.

## [5.10.0] — 2026-12-28 — *Personal Knowledge Graph & GraphRAG*
- **Full-Library Knowledge Graph Engine (`library-graph.ts` / `LibraryGraphEngine.kt`):** Pure, deterministic graph builder connecting **all** MLocker entities (`UserMedia`, `Genres`, `Tags`, `Collections`, `SmartCollections`, `Franchises` & relation orders, `JournalEntries`, `RatingHistory`, `ProgressLog`, `PlannedEntries`, `ActivitySessions`, `MediaUnits`, `MediaEvents`, `MediaProviderRefs`, and `CustomAchievements`), verified across TypeScript & Kotlin via `shared/fixtures/library-graph-v510.json`. Zero schema migrations (Desktop SQLite **v11** & Android Room **v2**).
- **Ollama GraphRAG Integration (`POST /api/assistant`):** Replaced partial table reads with tenant-isolated `loadUserLibraryGraph(userId)` + 1-hop `retrieveRelevantSubgraph(...)`, keeping prompts compact for small CPU models (`qwen2.5:1.5b`) while surfacing spoiler-masked journal notes, franchises, collections, tracked hours, and upcoming releases — plus live `graphMeta` chips in `/discover`.
- **Interactive Library Graph UI (`/graph` + Android `LibraryGraphCard`):** Added pan/zoom force-directed SVG graph with layer toggles, search, category filter, node cap, 1-hop ego-network highlighting, and Node Inspector on Desktop/Web (linked from Sidebar, Command Palette `Ctrl+K`, and `/discover`), paired with a Compose `Canvas` `LibraryGraphCard` on Android (`ExploreScreen` → Discover tab).
- **Security & Tests:** Added tenant-isolated `GET /api/graph` with Zod validation (`401`/`400` enforcement), `tests/api/graph.test.ts`, `tests/unit/library-graph.test.ts`, and `LibraryGraphEngineTest.kt`. Android bumped to `5.10.0` (`versionCode = 61`).

## [5.9.1] — 2026-12-28 — *Grounded Local AI Assistant Facts & Recency*
- **Pre-Computed Grounded Library Facts (`assistant-grounding.ts`):** Replaced the unorganized 80-line dateless text dump in `POST /api/assistant` with compact, intent-scoped Library Facts (totals, real `lastActivityAt` / `MediaEvent` / `ActivitySession` timestamps, completion dates, and explicit `REWATCHED / REPEATED` section showing `NONE` when zero titles have `repeatCount > 0`).
- **Fixed Wrong Answers & Turn Parroting on Small Local Models:** Scoped factual lookup intents (`rewatches`, `last_activity`, `last_completed`, `active`) to only their relevant section with Ollama's `system` prompt and `temperature: 0.1`, eliminating `qwen2.5:1.5b` rewatch hallucinations and turn echoing while dropping CPU latency from ~25s to ~1.4–3.8s.
- **Accurate Referenced Titles & Loading State:** Returned matching recent/active/rewatched titles (instead of unrelated backlog items) under **Referenced Titles**, and updated the **Ask** button on `/discover` to show `Asking…` while waiting. Android stays on its offline `LocalLibrarianCard` (`LibrarianEngine.kt`); version bumped in lockstep to `5.9.1` (`versionCode = 60`).

## [5.9.0] — 2026-12-28 — *Local Ollama Reliability & Timeout Handling*
- **Increased Local AI Timeouts:** Raised `POST /api/assistant` Ollama `/api/generate` timeout from `8s` to `90s` (and `GET /api/assistant` `/api/tags` check from `2.5s` to `4s`) so small CPU-only models like `qwen2.5:1.5b` complete full 80-item library prompts and cold loads without aborting.
- **Explicit Timeout & HTTP Errors:** Distinguished `AbortError`/`TimeoutError` (`504 OLLAMA_TIMEOUT`) from connection failures (`503 OLLAMA_UNREACHABLE`), included HTTP status + trimmed model name on non-OK Ollama responses, and trimmed whitespace from `localAiModel`. Android stays on its offline `LocalLibrarianCard` (`LibrarianEngine.kt`) with version bumped in lockstep to `5.9.0` (`versionCode = 59`).

## [5.8.1] — 2026-12-28 — *Ecosystem Settings Save Changes*
- **Explicit Save Changes Form:** Replaced per-field auto-save / `onBlur` calls in `EcosystemSettingsPanel` with a unified draft state, Enter-key submit support, and a **Save Changes** button so toggling multiple Optional Ecosystem Features (Achievements, Local AI / Ollama, Discord RPC) and editing the Ollama URL or model name saves all changes atomically without overwriting each other.
- **Test Connection Guard:** Disabled **Test Connection** while unsaved changes exist so it always tests the saved configuration.

## [5.8.0] — 2026-12-27 — *Linux & macOS Desktop Builds*
- **Native Linux Desktop Builds (`x64`):** Added `AppImage` and `deb` targets in `package.json` plus a dedicated `electron-linux` CI job that packages both installers and verifies clean SQLite **v11** startup and graceful shutdown under `xvfb-run`.
- **Native macOS Desktop Builds (Apple Silicon `arm64` + Intel `x64`):** Added unsigned `dmg` and `zip` targets (`identity: null`) plus a matrix `electron-macos` CI job (`macos-latest` for `arm64`, `macos-15-intel` for `x64`) bundling each architecture's native Prisma query engine.
- **Release Pipeline & Docs:** Extended `scripts/publish-release.mjs` to upload Linux (`.AppImage`, `.deb`, `latest-linux.yml`) and macOS (`arm64`/`x64` `.dmg`, `.zip`, `.zip.blockmap`, merged `latest-mac.yml`) assets alongside Windows, Android, and browser extensions, and updated `docs/index.html` with download links plus honest macOS Gatekeeper (`xattr -cr`) and Linux AppImage/deb setup instructions. Android version bumped to `5.8.0` (`versionCode = 57`) for unified alignment. Schema stays Desktop SQLite **v11** & Android Room **v2**.

## [5.7.0] — 2026-12-27 — *Standalone Android Mode*
- **Two Setup Modes on Android (Main App vs. Desktop Companion):** Added `FirstRunModeSetupDialog` so new Android users without a laptop can start MLocker as a **Standalone Phone App** (local profile with Display Name, optional `@username`, and optional 4–8 digit App Lock PIN) or choose **Desktop Companion** (pair via QR / LAN / Syncthing folder). Users can switch modes anytime in **Settings → APP MODE & LOCAL PROFILE** without losing data.
- **Salted PBKDF2 App Lock PIN:** Added pure-JVM `LocalProfileLogic.kt` (unit-tested in `LocalProfileLogicTest.kt`) using `PBKDF2WithHmacSHA256` (120,000 iterations, random 16-byte CSPRNG salt, constant-time `MessageDigest.isEqual`). Zero plaintext PINs are ever stored; raw hashes/salts remain private inside `TrackingPrefsStore`.
- **Android Home & Profile Polish:** Updated `SyncStatusBanner` on `HomeScreen` to show `"Standalone · <name> (on-device)"` when unpaired in standalone mode, gated `FirstRunModeSetupDialog` behind `mediaLoaded` so existing upgraded users never see a setup flash, and used `localDisplayName` for `.mltaste.json` / `.mlstats.json` exports. Desktop/Web already operates standalone; versions bumped together to `5.7.0`. Schema stays Desktop SQLite **v11** & Android Room **v2**.

## [5.6.0] — 2026-12-27 — *One-Click Rate on Platforms*
- **Direct External Rating Navigation (TS + Kotlin):** Added `src/lib/domain/rate-platforms.ts` and `RatePlatforms.kt` (`shared/fixtures/rate-platforms-v56.json` verified identically in Vitest & JUnit) building safe HTTPS-only links to **IMDb**, **Letterboxd**, **Trakt**, **TMDB**, **TVMaze**, **AniList**, **MyAnimeList**, **Kitsu**, **Goodreads**, **The StoryGraph**, **Open Library**, **Steam**, **Backloggd**, and **IGDB**.
- **Exact Title Links + Search Fallback:** Automatically navigates directly to the exact title page whenever a matching `MediaProviderRef` (or primary external ID like `tt1375666`, AniList/MAL ID, Steam AppID, or Open Library Work ID) exists, and safely falls back to the platform's search page otherwise. Rejects unsafe URL schemes (`javascript:`, `data:`).
- **Desktop/Web & Android UI:** Added `<RateOnPlatforms />` right beneath the **Personal Rating** slider on `/media/[id]` and a matching horizontal **`RATE ON PLATFORM`** chip row beneath `Rating (0 - 10)` in Android `DetailScreen` — zero OAuth secrets, zero scraping, zero ToS issues. Schema stays Desktop SQLite **v11** & Android Room **v2**.

## [5.5.0] — 2026-12-27 — *Shareable Collections, Stats & Friend Comparisons*
- **Portable `.mlcollection.json` & `.mlstats.json` (TS + Kotlin):** Extended `src/lib/domain/collection-export.ts` and added `ShareableExport.kt` (`shared/fixtures/shareable-v55.json` verified identically in Vitest & JUnit) with Zod-validated portable collection & stats snapshot exporters/parsers.
- **Offline Friend Library Comparison:** Added `compareStatsSnapshots` / `ShareableExport.compareStats` computing overlap %, shared titles, **shared backlog picks** to watch/read together, and biggest rating splits — 100% local, zero mandatory cloud.
- **Desktop/Web & Android UI:** Added `.json` portable export on `/collections`, `.mlstats.json` export & comparison panel on `/taste`, **Share `.mlcollection.json`** in Android `CollectionsScreen`, and **Share `.mlstats.json` Snapshot** in Android `ExploreScreen`. Schema stays Desktop SQLite **v11** & Android Room **v2**.

## [5.4.0] — 2026-12-27 — *Advanced Smart Collections*
- **AND / OR Rule Engine (TS + Kotlin):** Upgraded `src/lib/domain/smart-collections.ts` and added `SmartCollectionsEngine.kt` (`shared/fixtures/smart-collections-v54.json` verified identically in Vitest & JUnit) supporting `logicMode: "all" | "any"`, `minRepeatCount`, `hasProviderRef`, and `inactiveDaysMin` alongside existing category/status/genre/rating/year/favorite rules.
- **Desktop/Web & Android Rule Builder:** Enriched `GET /api/smart-collections` with `repeatCount`, `hasProviderRef`, and `lastActivityAt`, upgraded `SmartCollectionsPanel` with live match preview + AND/OR toggle, and added a matching **Smart** tab in Android `CollectionsScreen` persisted in `TrackingPrefsStore`. Schema stays Desktop SQLite **v11** & Android Room **v2**.

## [5.3.0] — 2026-12-27 — *Franchise Intelligence & Relationship Mapping*
- **Franchise Domain Engine (TS + Kotlin):** Added `src/lib/domain/franchise-engine.ts` and `FranchiseEngine.kt` (`shared/fixtures/franchise-v53.json` verified identically in Vitest & JUnit) supporting `main`/`prequel`/`sequel`/`spinoff`/`adaptation`/`side_story` relationships, `recommended`/`chronological`/`release` sorting, canon completion %, and next unfinished entry lookup.
- **Tenant-Isolated `/api/franchises` & `/api/franchises/[id]`:** Reuses existing Prisma `Franchise` + `FranchiseEntry` tables with zero DB migration, strict `401` auth, Zod payload validation, and `userMediaId` ownership verification (`404` on cross-user IDOR attempts).
- **Desktop/Web & Android UI:** Added `FranchisesPanel` on `/collections` and a **Franchises** tab inside Android `CollectionsScreen` persisted in `TrackingPrefsStore`. Schema stays Desktop SQLite **v11** & Android Room **v2**.

## [5.2.0] — 2026-12-27 — *Advanced Personal Analytics & Annual Recap*
- **Annual Recap & Analytics Engine (TS + Kotlin):** Added `src/lib/domain/annual-recap.ts` and `AnnualRecap.kt` (`shared/fixtures/annual-recap-v52.json` verified identically in Vitest & JUnit) computing completion velocity (`/mo`), active tracked hours, peak month, unit completions, rewatches/repeats, rating drift across repeat ratings, top genres, and portable Markdown formatting.
- **Tenant-Isolated Recap API (`GET /api/stats/recap?year=YYYY`):** Enforces `401` auth and Zod year validation (`2000–2100`), aggregating strictly from the signed-in user's library, sessions, `MediaEvent`, and `RatingHistory`.
- **Desktop/Web & Android Recap UI:** Added year picker, KPI summary grid, and **Markdown / JSON** export on `/stats`, plus a matching **Annual Recap** card with year steppers and Android **Share Markdown** intent in `StatsScreen`. Schema stays Desktop SQLite **v11** & Android Room **v2**.

## [5.1.0] — 2026-12-27 — *Natural-Language Library Search*
- **Natural-Language Search Parser (TS + Kotlin):** Added `src/lib/domain/nl-search.ts` and `NlSearchParser.kt` (`shared/fixtures/nl-search-v51.json` verified identically in Vitest & JUnit) turning phrases like *"unwatched sci-fi movies under 2h rated 8+"*, *"games I dropped after 5h"*, and *"completed anime I rewatched"* into structured filter chips (`type`, `status`, `genre`, `rating`, `hours`, `favorite`, `rewatched`).
- **Interactive Chip Toggles (Desktop/Web & Android):** Integrated live parsed-filter chip bars into Desktop `/library` and Android `LibraryScreen` so users can inspect, toggle off individual constraints, or combine with free-text matching. Schema stays Desktop SQLite **v11** & Android Room **v2**.

## [5.0.0] — 2026-12-27 — *AI Media Librarian*
- **History-Grounded Media Librarian Engine (TS + Kotlin):** Added `src/lib/domain/librarian.ts` and `LibrarianEngine.kt` (`shared/fixtures/librarian-v50.json` verified in Vitest & JUnit) handling rewatch/reread/replay history, progress recaps, *"Why should I watch X?"* genre-affinity pitches, active titles, and recent completions — grounded in `repeatCount`, `MediaUnit` counts, `MediaEvent` counts, and latest notes.
- **Multi-Turn `/api/assistant` (Loopback Ollama Strictly Gated):** Added Zod-validated multi-turn `history` (trimmed to 6 turns) and rich Title–Unit–Event history context while keeping Ollama strictly locked to loopback `127.0.0.1` (`403 OLLAMA_NOT_CONNECTED` otherwise; SSRF-safe against non-loopback URLs). Upgraded `/discover` with a multi-turn thread, quick prompt chips, and referenced-title links.
- **Android On-Device Local Librarian:** Added an instant, zero-network **Local Library Librarian** card in `ExploreScreen` (Discover tab) powered by `LibrarianEngine` over Room, while keeping the Ollama section honestly labeled Desktop loopback-only. Schema stays Desktop SQLite **v11** & Android Room **v2**.

## [4.9.0] — 2026-12-27 — *Onboarding & Sync Protocol v2 (Live Event Sync)*
- **SyncProtocol v2 History Deltas (TS + Kotlin):** Added backwards-compatible `historyBundle` (`MediaProviderRef`, `MediaUnit`, `MediaEvent`) across `/api/local-sync/pull?protocol=2`, `/api/local-sync/push`, Electron LAN gateway proxy, and Android `PinnedLanClient`/`SyncCoordinator`/`MediaRepository`. Verified identically against `shared/fixtures/sync-v2-v49.json` with deterministic LWW, monotonic event tombstones, alias resolution, 2-pass unit parent remapping, and strict tenant ownership validation (v1 peers remain unaffected; zero raw SQLite file syncing).
- **Onboarding Polish (Desktop/Web & Android):** Upgraded Desktop `OnboardingWizard` completion step with direct **Pair Android / Extension** and **Open What Next?** shortcuts (preserving all theme/palette/backdrop/glassmorphism controls in Step 1), and added a dismissible **Welcome to MLocker** Quick Setup card on Android `HomeScreen` (`TrackingPrefsStore.onboardingDismissed`). Schema stays Desktop SQLite **v11** & Android Room **v2**.

## [4.8.0] — 2026-12-27 — *Notification & Release Alerts Polish*
- **Shared Release Alerts Domain (TS + Kotlin):** Added `src/lib/domain/release-alerts.ts` and `ReleaseAlerts.kt` (`shared/fixtures/release-alerts-v48.json` verified identically in Vitest & JUnit) providing UTC-safe urgency buckets (`overdue`, `today`, `soon`, `upcoming`), overnight & same-day Quiet Hours suppression, snooze presets (`1d`, `3d`, `7d`), and dismissed-alert filtering.
- **Desktop/Web Release Reminders Polish:** Upgraded `ReminderSettings` with Quiet Hours start/end selectors and snooze/dismiss reset, upgraded `ReleaseReminders` to check both `/api/up-next` and custom `/api/releases` reminders while honoring Quiet Hours/snoozes/dismissals, and added urgency badges plus `+1d`/`+3d`/Dismiss controls on `/discover`.
- **Android Local Release Alerts & Quiet Hours:** Added persisted `LocalReleaseAlert` and `QuietHoursConfig` in `TrackingPrefsStore` and a full **Release Alerts & Quiet Hours** card in `ExploreScreen` (Discover tab) with quick date chips, urgency tags, snooze/dismiss, and quiet-hours steppers. Schema stays Desktop SQLite **v11** & Android Room **v2**.

## [4.7.0] — 2026-12-27 — *Metadata Refresh Manager*
- **Selective Metadata Refresh Engine (TS + Kotlin):** Added `src/lib/domain/metadata-refresh.ts` and `MetadataRefresh.kt` (`shared/fixtures/metadata-refresh-v47.json` verified in Vitest & JUnit) supporting `missing_only` and `overwrite_selected` across `posterUrl`, `year`, `genres`, and `overview` — never touching ratings, reviews, progress, status, notes, favorites, or history.
- **Upgraded `/api/media/enrich`:** Added optional `mediaId` (tenant-isolated single-title refresh), `mode`, `fields`, and `includeAll` parameters while staying 100% backwards-compatible with legacy cover enrichment callers.
- **Desktop/Web & Android Manager UI:** Added `MetadataRefreshPanel` (with bulk progress, Cancel/Stop, and field toggles) in Settings, plus a matching **Metadata Refresh Manager** card in Android `SettingsScreen`. Schema stays Desktop SQLite **v11** & Android Room **v2**.

## [4.6.0] — 2026-12-27 — *Duplicate Detection, Merging & Cross-Provider Matching*
- **Cross-Provider Duplicate Matching (TS + Kotlin):** Upgraded [duplicates.ts](src/lib/domain/duplicates.ts) and added pure Kotlin `DuplicateMatcher.kt` (`shared/fixtures/duplicates-v46.json` verified identically in Vitest & JUnit) using Union-Find clustering across both normalized titles and shared `MediaProviderRef` IDs (e.g. matching `"Attack on Titan"` with `"Shingeki no Kyojin"` via `anilist:16498`) while keeping separate categories distinct.
- **History-Safe Merge Transaction:** Fixed `POST /api/media/merge` (and Android `MediaRepository.mergeDuplicates`) to safely reassign and deduplicate `MediaProviderRef`, `MediaUnit` (with parent hierarchy remapping), and `MediaEvent` records alongside sources, collections, sessions, ratings, and journal entries, while preserving `repeatCount` and `lastActivityAt`.
- **Desktop/Web & Android Merge UI:** Updated `DuplicateMergePanel` with `Title + Provider ID` / `Shared ID` badges and reassigned unit/event/provider dry-run counts, and added a full **Duplicates & Cross-Provider Merge** card to Android `SettingsScreen`. Schema stays Desktop SQLite **v11** & Android Room **v2**.

## [4.5.0] — 2026-12-27 — *Expanded Android Share-to-MLocker*
- **Share-to-MLocker Quick-Add & Quick Progress (Android):** Sharing a URL/text from any Android app now extracts `Intent.EXTRA_SUBJECT` + text, auto-guesses a clean title & category (`ReaderTrackingRules.guessSharedTitle` / `guessSharedMediaType`), and lets you toggle **Quick-Add New** (editable title, category chips, status chips, dedupe + link) or **Link Existing** (with live search filter and `+1` progress increment right next to matched sources).
- **Honest Completed/Dropped Handling:** Adding a `completed` title via Share-to-MLocker saves and opens its Detail screen instead of launching automatic tracking.
- **Full Parity & Customization Preserved:** Completes capture parity alongside `v4.4.0`'s Browser Extension Quick-Add. Zero DB migration — stays Desktop SQLite **v11** & Android Room **v2**. All 5 palettes, saved custom themes, GIF/video backgrounds (up to 150 MB), tint swatches, sliders, Full Glassmorphism Mode, and Readable Text Color overrides remain intact.

## [4.4.0] — 2026-12-27 — *Browser Extension Quick-Add*
- **One-Click Quick-Add from Active Tab (Chrome/Edge/Brave & Firefox MV3):** Added a **Quick-Add new title** card directly inside the extension popup with privacy-safe `tab.title`/`tab.url` heuristics (`extension/lib/title-clean.js` — zero DOM scraping, zero page-content access). Choose category, status, and whether to attach & track the current site (host permission requested synchronously on click).
- **Scoped Quick-Add API (`POST /api/extension/quick-add`):** Authenticates via the scoped extension device token (`401` when unauth/revoked), enriches metadata best-effort from key-free catalogues, deduplicates against existing `(userId, mediaType, normalizedTitle)` records, skips non-trackable catalogue/storefront links cleanly, and emits live sync updates. Zero DB migration — stays Desktop SQLite **v11** & Android Room **v2**.
- **Platform Note:** Browser Extension Quick-Add is browser-companion specific; Android already handles URL sharing and gains its expanded Share-to-MLocker Quick-Add flow in **`v4.5.0`**.
- **Full User Customization Preserved:** All 5 built-in palettes, saved custom themes, GIF/video backgrounds (up to 150 MB), 16 tint swatches + custom hex, sliders, Full Glassmorphism Mode, and Readable Text Color overrides remain completely intact across Desktop/Web and Android.

## [4.3.0] — 2026-12-27 — *Connected Importers (Trakt, AniList, Steam & StoryGraph)*
- **Upgraded AniList, Trakt, Steam & StoryGraph Importers (Desktop/Web & Android):**
  - **AniList (`.json`):** Now imports covers, HTML-sanitized descriptions, fuzzy `startedAt`/`completedAt` dates, repeat (`rewatch`/`reread`) tags, and collision-free canonical `anilist.co` source links.
  - **Trakt (`.json`):** Now accepts both array and full-object exports (`watched_movies`, `watched_shows`, `movies`, `shows`, `ratings`, `watchlist`, `history`), merges duplicate watched/rating rows, and attaches canonical `trakt.tv` links.
  - **Steam (`.json` / `.csv`):** Now maps `appid`, `playtime_forever` / `Hours Played` / `Playtime`, and canonical Steam store links.
  - **StoryGraph (`.csv`):** Now distinguishes `currently-reading` (`in_progress`) from `read` (`completed`), maps `Read Count > 1` to `reread`, falls back to `Dates Read`, and attaches `thestorygraph.com/books/<uid>` links.
- **Android External Importer Parity:** Added pure Kotlin `ExternalImporters.kt` (`shared/fixtures/connected-importers-v43.json` verified by both Vitest & JUnit). Picking any AniList/Trakt/Steam/StoryGraph file on Android now auto-detects the format and feeds directly into the **v4.2.0 Import Preview & Conflict Resolution** dialog.
- **Guided Local-First Importer UI:** Added a **Connected Importers** card in Settings detailing exact export steps and imported fields (zero tokens, zero OAuth, 100% local file import). Schema remains Desktop SQLite **v11** & Android Room **v2**.
- **Full User Customization Preserved:** All 5 built-in palettes, saved custom themes, GIF/video backgrounds (up to 150 MB), 16 tint swatches + custom hex, sliders, Full Glassmorphism Mode, and Readable Text Color overrides remain completely intact across Desktop/Web and Android.

## [4.2.0] — 2026-12-27 — *Import Preview & Conflict Resolution UI*
- **Interactive Import Preview & Conflict Resolution (Desktop/Web & Android):** Upgraded library imports so dry-run previews surface side-by-side **Now vs. File** conflict diffs (`year`, `status`, `rating`, `review`, `favorite`, `progress`, `genres`, `tags`, `poster`), bulk conflict strategies (`Keep existing / Skip`, `Smart merge`, `Overwrite existing`), per-row action overrides, and checkable **New titles** selection before anything is written.
- **Shared Pure-Domain Merge Rules (TS + Kotlin):** Added `src/lib/domain/import-conflicts.ts` and `ImportConflicts.kt`, verified identically against `shared/fixtures/import-conflicts-v42.json`. Smart merge keeps higher progress, unions genres/tags, preserves favorites, and promotes status without erasing existing metadata.
- **Backwards-Compatible Multipart Import API:** Extended `POST /api/data/import` to accept both raw binary bytes (legacy callers) and `multipart/form-data` (`file`, `defaultConflict`, Zod-validated `resolutions` map) with strict `userId`-scoped `updateMany`. Zero DB migration — stays Desktop SQLite **v11** & Android Room **v2**.
- **Full User Customization Preserved:** All 5 built-in palettes, saved custom themes, GIF/video backgrounds (up to 150 MB), 16 tint swatches + custom hex, sliders, Full Glassmorphism Mode, and Readable Text Color overrides remain completely intact across Desktop/Web and Android.

## [4.1.0] — 2026-12-27 — *The Decision Engine*
- **Unified "What Next?" Decision Engine (Desktop/Web & Android):** Upgraded discovery with mood presets (`Cozy`, `Adrenaline`, `Cerebral`, `Epic`, `Dark`, `Uplifting`, `Atmospheric`, `Quick Win`), available-time budgets (`Any`, `≤ 30m` to `≤ 12h`), a global **Prefer Shorter** toggle, transparent explanation tags (`Matches <Mood> mood`, `Similar to your likes`, `Short commitment`, `Fits within <Time>`), and shared TS/Kotlin pure-domain ranking verified against `shared/fixtures/decision-engine-v41.json`.
- **Recommendation Feedback Loop:** Added `More like this`, `Not in mood` (7-day snooze with automatic expiry), `Already seen elsewhere`, and `Not interested` controls with live active feedback summary and one-click Reset. Persisted in `User.ecosystemPreferences` on Desktop/Web (zero DB migration — stays SQLite **v11**) and `TrackingPrefsStore` on Android (stays Room **v2**).
- **Release Calendar & Reminders + Action-First Dashboard:** Added tenant-isolated `GET`/`POST`/`DELETE /api/releases` backed by `PlannedEntry` (`kind: "release"`), integrated into the **What Next?** page alongside the existing gated loopback Ollama assistant. Added a **What Next?** shortcut button directly on the Dashboard header.
- **Full User Customization Preserved:** All 5 built-in palettes, saved custom themes, GIF/video backgrounds (up to 150 MB), 16 tint swatches + custom hex, Frost/Tint/Saturation/Surface wash sliders, Full Glassmorphism Mode, and Readable Text Color overrides remain completely intact across Desktop/Web and Android.

## [4.0.0] — 2026-12-27 — *Media Intelligence (Title–Unit–Event Architecture)*
- **Title–Unit–Event Schema (Desktop SQLite v11 & Android Room v2):** Added `MediaProviderRef`, `MediaUnit`, and `MediaEvent` tables (keeping existing `ActivityEvent` pulse auditing intact and preserving cached counters on `UserMedia`, plus `repeatCount` and `lastActivityAt`). Included committed Room v1 schema JSON (`android/app/schemas/.../1.json`), explicit `MIGRATION_1_2` (no destructive fallback), and full `v1 → v10 → v11` upgrade regression tests.
- **Unit-Level Tracking, Rewatches & Multi-Provider APIs:** Added tenant-isolated REST endpoints (`/api/media/[id]/history`, `/units`, `/units/[unitId]`, `/events`, `/events/[eventId]`, `/rewatch`, `/providers`, `/providers/[refId]`) and Android `MediaRepository` parity methods with atomic counter projection and idempotent legacy migration from `ProgressLog`, `RatingHistory`, and primary external IDs.
- **Portable Backup/Import Compatibility:** Extended `.zip` backups with optional `history.json` (`providerRefs`, `units`, `events`) while keeping all v3.x exports and `SyncProtocol v1` LAN/folder peers 100% backwards-compatible.
- **Redesigned Detail History & 6-Section Navigation (Full Customization Preserved):** Added `MediaHistoryPanel` on Desktop/Web and `MediaHistorySection` on Android for seasons/episodes, chapters/volumes, game milestones, movie viewings, per-unit ratings, rewatch/reread/replay cycles, provider references, and event history with undo. Consolidated Desktop navigation around **Dashboard**, **Library**, **What Next?**, **Collections**, **Activity**, and **Insights** (plus Settings & quick links, preserving `/search`, `/backlog`, and `/taste`). Added `×N` repeat badges on `MediaCard`. All 5 palettes, saved custom themes, GIF/video backgrounds (up to 150 MB), tint swatches, sliders, Full Glassmorphism Mode, and Readable Text Color overrides remain fully intact.

## [4.0.0-alpha.1] — 2026-12-27 *(Pre-release — Milestone 6.2)*
- **Shared Title–Unit–Event Media History Model (TS + Kotlin):** Added pure-domain `src/lib/domain/media-history.ts` and `MediaHistoryModel.kt` defining `MediaProviderRef`, `MediaUnit`, `MediaEvent` (preserving existing `ActivityEvent` pulse auditing and cached counters on `UserMedia`), deterministic multi-provider deduplication, cross-device unit keys, rewatch/reread/replay tracking, per-unit rating revision history, tombstone-safe replay, and counter projections.
- **Shared Cross-Platform Test Fixtures:** Added `shared/fixtures/media-history-v4.json`, verified identically by Vitest (`tests/unit/media-history.test.ts`) and JUnit (`MediaHistoryModelTest.kt`).
- **Sequential Pre-release Shipping:** Updated extension packers (valid MV3 base versions with prerelease zip filenames) and `scripts/publish-release.mjs` (`prerelease: true`, `alpha.yml` support) so M6.2–M6.9 ship sequentially without triggering production **v3.10.0** auto-updaters.

## [3.10.0] — 2026-12-27
- **Milestone 6.1 — Stabilization & Migration Readiness (Pre-v4.0 Foundation):**
  - **Android Room Migrations & Schema Export:** Enabled `exportSchema = true` in `MLockerDatabase`, configured KSP `room.schemaLocation` (`android/app/schemas/`), added an explicit `ALL_MIGRATIONS` registry (no `fallbackToDestructiveMigration()`), and verified & uploaded exported Room schema JSONs in GitHub Actions CI.
  - **Desktop v1 → v10 Upgrade Verification:** Added `tests/database/migrations-v10.test.ts` validating seeded v1 data upgrading cleanly all the way to v10 (`ProgressLog`) with intact foreign keys, `PRAGMA integrity_check = ok`, and safe downgrade refusal. Exported `PROGRESS_LOG_MIGRATION_SQL` / `PROGRESS_LOG_MIGRATION_CHECKSUM` from `electron/database/migrations.js`.
  - **Security Dependency Maintenance:** Upgraded `next` & `eslint-config-next` (`16.3.4` → `16.5.3`) and `fflate` (`0.8.2` → `0.8.4`) to remediate critical/moderate production advisories.
  - **Library Pagination & Performance:** Added backwards-compatible `offset` and `includeTotal` pagination support on `GET /api/media` (`{ items, total, hasMore, nextOffset }`) with deterministic tie-breaking and `tests/api/media-pagination.test.ts`, plus incremental `48`-card paging (**Show more** / **Show all**) on the Library page for large collections.
  - **Smarter Local AI Assistant Context:** Replaced blind `.slice(0, 80)` in `POST /api/assistant` with pure-domain relevance scoring (`selectRelevantAssistantContext` + `formatAssistantContextLine`) matching titles, genres, tags, progress, status, favorites, and duration hints.
  - **Docs & Roadmap Alignment:** Updated `docs/privacy.html` (Firefox extension, Android updates, loopback Ollama, local GIF/video backdrops), refreshed `AGENTS.md` (Next.js 16, Electron 45, Android, Firefox, theme-preservation invariant, v4.0 `MediaUnit`/`MediaEvent` naming note), and locked the `v3.10.0 → v5.0` roadmap in `implementation-plan.md`.

## [3.9.0] — 2026-12-27
- **Animated GIF & Video Backgrounds (Desktop/Web & Android, up to 150 MB):** Expanded **Background Media & Glass Tint** to support static images, animated GIFs / animated WebP, and muted looping **MP4 / WebM** video backgrounds up to **150 MB** with full frost, tint, saturation, glassmorphism, and readable-text controls.
  - **Desktop / Web:** Switched IndexedDB wallpaper storage from base64 data URLs to raw `Blob`s with `URL.createObjectURL` lifecycle cleanup and race protection (legacy saved data URLs still load seamlessly). Split media-change events from slider events so dragging Frost/Tint/Saturation never reloads the video. Added a **Pause background video** toggle plus automatic pause when the window is hidden or `prefers-reduced-motion` is enabled.
  - **Android Companion:** Added `coil-gif` (`ImageDecoderDecoder` on Android 9+ / `GifDecoder` on Android 8) so animated GIFs and animated WebP now animate properly. Added `LoopingBackdropVideo` (`TextureView` + `MediaPlayer` with center-crop transform, Android 12+ `RenderEffect` blur & saturation, lifecycle pause/resume, and a **Pause background video** switch). Switched the picker to `OpenDocument` (`image/*`, `video/mp4`, `video/webm`), raised the cap to **150 MB** with a pre-copy size check, and added pure Kotlin media classification tests.

## [3.8.1] — 2026-12-27
- **Completed Titles Never Tracked (Desktop/Web, Extension & Android):** Fixed a bug where exiting a title on a shared streaming/reading site (e.g. `netflix.com`) could fall back to tracking a previously completed title saved on that domain.
  - **Backend / Desktop:** `GET /api/extension/sources` now excludes both `completed` and `dropped` titles/sources; `POST /api/sessions` (timed sessions only — manual logging remains allowed) and `POST /api/sessions/offline` return `403 TITLE_COMPLETED`; `POST /api/sessions/heartbeat` and `PATCH /api/media/[id]` immediately seal open sessions without crediting extra time when a title becomes `completed`; `ActiveSessionTracker` disables starting a timer on completed titles.
  - **Browser Extension:** `match.js` filters out `completed` and `dropped` entries in `pickSource`, `matchTitleInList`, and `originPatterns`; `background.js` handles `TITLE_COMPLETED` cleanly and immediately closes any active/paused session whose title disappears from freshly synced sources.
  - **Android:** `ReaderTrackingRules.isTrackableMediaStatus` excludes `completed` and `dropped` titles across Share-to-MLocker, App Usage picker, `ReaderScreen`, and `DetailScreen`, and `MediaRepository` rejects `startSession` / auto-seals open sessions on `completed` titles.

## [3.8.0] — 2026-12-26
- **Android Full Customization & Poster Cache Parity:** Brought the Android companion up to full feature parity with Desktop/Web — multiple saved named custom themes (Name, Background, Sidebar/Nav, Card, Accent, Text, live preview, edit & delete), local wallpaper picker (stored privately in app storage, 15 MB cap), **16 tint swatches** + custom tint hex, **Frost / Tint / Colour saturation / Surface wash** sliders, **Full Glassmorphism Mode** across bars/hero/cards/screens, **Readable text color** presets (**Theme**, **Light**, **Dark**, **Custom** with auto polarity & preview card), and **Poster Cache & Diagnostics** (stats, **Cache All**, **Clear Non-Library**, **Clear All**, **Refresh**).

## [3.7.2] — 2026-12-26
- **Smart Priority Queue Posters:** Added cached, self-healing `2:3` poster thumbnails to the **Smart Priority Queue** rows and **What Should I Consume Now?** spotlight card on Backlog Intelligence (Desktop/Web) and `ExploreScreen` (Android), with cleaner rank/title/reason alignment, category-colored labels, and improved text contrast.

## [3.7.1] — 2026-12-26
- **Full Glassmorphism Mode & Readable Text Colors:** Added a **Full Glassmorphism Mode** toggle in Settings → Customization (automatically enabled when uploading a custom background image) that moves the sidebar, mobile bars, Spotlight Hero, detail hero, cards, inputs, selects, buttons, stats strip, Command Palette, bulk bar, and dialogs onto cohesive frosted smoked/pearl glass with specular rims and contrast vignette. Added **Readable Text Color** presets (**Theme Default**, **Crisp Light**, **Crisp Dark**, **Custom** hex picker with automatic dark/light glass polarity matching), live readability preview card, and flash-free boot hydration.

## [3.7.0] — 2026-12-26
- **Search & Add Poster Visibility Fix:** Fixed invisible poster images on Search & Add results and Trending Movies (previously stuck at `opacity: 0` because `data-loaded="true"` was missing) and switched `.media-card-poster-img` to default visible with fade-in only while `data-loaded="false"`. Added `SearchPosterImage` with local `/api/posters` caching and direct-URL fallback.
- **Immediate Boot Caching:** Removed the 1.5s startup delay and permanent cleared flag in `AppShell` so `POST /api/posters` immediately caches every library and trending movie poster on app boot; removed the 250-item cap on Android startup Coil prefetch.
- **Two Clear Cache Options:** Added `scope=all` and `scope=non-library` to `DELETE /api/posters`, tenant-scoped library vs. non-library breakdown in `GET /api/diagnostics`, and separate **Clear Non-Library Cache** and **Clear All Cache** buttons in Settings → Diagnostics.

## [3.6.2] — 2026-12-26
- **MLocker Assistant Gated Behind Ollama Connection:** Disabled the MLocker Assistant across Desktop/Web (`Discover` page and `POST /api/assistant`) and Android (`ExploreScreen`) unless a loopback-only local Ollama server is explicitly enabled and reachable. Added `GET /api/assistant` connection probing, a **Test Connection** button with detected models in Settings → Optional Ecosystem Features, and removed the offline rules fallback (`403 OLLAMA_NOT_CONNECTED` / `503 OLLAMA_UNREACHABLE`).

## [3.6.1] — 2026-12-26
- **Android Compose Fix:** Moved \emember(...)\ filters for non-game Spotlight slides out of \LazyListScope\ into \HomeScreen\ composable scope so Android builds cleanly.

## [3.6.0] — 2026-12-26
- **Spotlight Hero Excludes Games:** Filtered games out of the top Spotlight Hero carousel on both Desktop/Web and Android so only movies, TV shows, anime, manga, and books appear there (since games cannot be launched via MLocker yet). Games remain visible everywhere else. Also fixed React 19 ESLint checks in appearance panels and allowlisted \open-in-app-browser\ in preload channel tests.

## [3.5.3] — 2026-12-26
- **Spotlight Hero Button Fix:** Removed the duplicate \+\ icon rendered beside \+1 Ep\ / \+1 Ch\ / \+1h\ on the Spotlight Hero quick-increment button.

## [3.5.2] — 2026-12-26
- **Offline Library Posters by Default:** Set \MLOCKER_USER_DATA\ in Electron so cached posters persist in \userData/posters/\, added \POST /api/posters\ background pre-warming in \AppShell\ (respects explicit **Clear Cache**) plus a **Cache All Posters** button in Diagnostics, and added background Coil disk prefetch on Android startup.

## [3.5.1] — 2026-12-26
- **Clear Poster Cache & Cleaner Diagnostics:** Added \DELETE /api/posters\ and a **Clear Cache** button in Settings → Diagnostics, and removed the unnecessary **SQLite Schema** box from the Diagnostics UI and copied report.

## [3.5.0] — 2026-12-26
- **Discover Card Posters:** Added cached, self-healing poster thumbnails to **Discover** cards on Desktop/Web (\usePosterFallback\ + category colors) and Android (\MediaPoster\ thumbnails in \ExploreScreen\).

## [3.4.0] — 2026-12-26
- **Original Logo Restored:** Restored the original octagonal architectural MLocker logo across Web/Desktop (\BrandMark\, \icon.svg\, \avicon.ico\), Electron (\.ico\/\.png\), Browser Extension, Android Compose & launcher drawables, and docs assets.

## [3.3.0] — 2026-12-26
- **Expanded Achievements & Shareable Badges:** Expanded achievements from 7 to 18 across all 6 categories, ratings, favorites, and total hours with Bronze/Silver/Gold/Legend tiers, progress bars, and **Share Badge** PNG card downloads (parity on Android).

## [3.2.0] — 2026-12-26
- **Trending Movie Posters in Search:** Added key-free \GET /api/trending\ powered by Apple's live Top Movies chart so the **Search & Add** screen displays trending movie posters right away instead of an empty blank state.

## [3.1.0] — 2026-12-26
- **Background Image & Glass Tint (RustyFiles-Style):** Added local wallpaper picker (stored privately in IndexedDB), 16 preset background tint swatches plus custom hex tint, **Frost** / **Tint** / **Colour saturation** / **Surface wash** sliders, translucent frosted cards/sidebar, and **Reset to defaults** in Settings → Customization.

## [3.0.0] — 2026-12-26
- **Custom Theme Builder (Major Release):** Added a full custom theme creator across Desktop/Web and Android — name, pick, preview, edit, save, apply, and delete custom palettes (Background, Sidebar, Cards, Accent, Text) with automatic derived hover/border/contrast shades and flash-free boot hydration.

## [2.3.1] — 2026-12-26
- **Uppercase Username Support:** Allowed uppercase (\A–Z\) characters in usernames, preserving chosen casing on registration and update while keeping uniqueness checks and sign-in case-insensitive.

## [2.3.0] — 2026-12-26
- **Desktop In-App Browser Option:** Added an isolated, hardened in-app browser window (\open-in-app-browser\ IPC) with Back/Forward/Reload/External menu controls, side-by-side **In App** / **Browser** actions on saved links, and a **Default Link / Resume Behavior** setting in Desktop Settings.

## [2.2.0] — 2026-12-26
- **Android Direct In-App Browser Resume:** Clicking **Resume** on the mobile Spotlight Hero opens the registered link directly inside MLocker's built-in WebView browser interface (\ReaderScreen\) instead of prompting the system browser chooser.

## [2.1.1] — 2026-12-26
- **Clean Username Display:** Removed the leading \@\ prefix from displayed usernames in the sidebar footer, Settings account header/toasts, and shareable PNG cards.

## [2.1.0] — 2026-12-26
- **Direct Resume Launch (Desktop/Web & Android):** Clicking **Resume** on the top Spotlight Hero title card now directly opens the title's registered external link in your browser (movies, TV shows, anime, manga, books, games — any `in_progress` title with a valid HTTP/HTTPS source saved).
- **Smart Primary Link Selection:** Added pure-domain `pickPrimaryLaunchSource` on both Desktop/Web (`src/lib/domain/source-domain.ts`) and Android (`DomainValidators.pickPrimaryLaunchSource`) to pick the best safe link matching the media category (preferring `stream`/`reader`/`game` over reference databases like IMDb/MAL, with deterministic `createdAt` tie-breaking).
- **Quick Details Access & Error Feedback:** Desktop/Web shows a compact **Details** button beside **Resume** when launching externally and reports launch failures via toast; Android opens the title detail page when tapping the card or poster, keeps `+1` quick-increment intact, and orders `observeAllSources()` deterministically by creation time.

## [2.0.0] — 2026-12-25
- **Bookmark M Identity (Theme-Reactive):** Replaced the app mark across Web/Desktop, Electron `.ico`/`.png`, Extension icon, Android Compose & launcher vectors, Share PNG cards, and GitHub Pages with the new **Bookmark M** emblem whose ribbon color adapts dynamically to all 5 selectable palettes.
- **Android Self-Updater & Parity:** Added `AndroidUpdateChecker` (checks GitHub Releases automatically and on-demand in Settings, downloads the APK, and opens the system installer via `FileProvider`), theme-reactive `MLockerBookmarkLogo`, and Books (no chapters) + expanded Taste Archetype parity. In-app reader remains mobile-specific while Desktop launches external sites.
- **Browser Extension Movie/Show Logging Fix + Firefox MV3 Port:** Fixed `tracker.js` so logging continues while the registered tab stays active & focused (even with zero mouse/keyboard movement during movies/shows), pausing only on tab switch, unfocus, screen lock, or manual pause. Added `scripts/pack-extension-firefox.mjs` for Firefox 121+ MV3 builds.
- **Taste Profile Archetype Overhaul & Friend Compare (.zip / .json):** Split `sports` out of **The Odyssey Seeker** into **The Competitor** and expanded to 10 distinct archetypes (**The Futurist**, **The Realm Walker**, **The Chronicler**, **The Quiet Observer**, etc.) on both Web/Desktop and Android. Compare Friend File now accepts both `.zip` backups and `.json` / `.mltaste.json` files, with **Export taste (.json)** in Settings.
- **Books Cleanup:** Removed chapter fields/steppers/prompts from Books & Novels (`novel`/`book`) across Web/Desktop and Android while keeping Manga chapter tracking intact.
- **Collections & Lists Polish:** Added drag-and-drop manual ordering (`POST /api/collections/[id]/reorder`) + accessible arrows, shareable Collection PNG cards (`1080×1080` / `1080×1920`), and Markdown (`.md`) / XSS-safe HTML (`.html`) list exports.
- **Progress History Log (Schema v10):** Added `ProgressLog` model/migration (`20261225000000_progress_log`) recording date-stamped episode, chapter, hour, and status changes automatically on title detail pages.
- **Monthly / Yearly Recap PNG Cards:** Added shareable recap card exports right on `/stats` reusing the active theme palette.
- **Scheduled Automatic Local Backups & Dry-Run Previews:** Added rolling compressed `.zip` snapshots (`electron/auto-backup.js`, daily/weekly, keep last N, folder picker in Settings) and dry-run merge previews in `DuplicateMergePanel` (`POST /api/media/merge` `dryRun: true`).
- **Desktop Quick-Log Hotkey & Batch Tagging:** Added global `Ctrl+Shift+M` shortcut launching the hardened `/quick-log` mini-window, plus batch `addTags` / `removeTags` in `BulkActionBar` & `POST /api/media/bulk`.
- **Spotlight Hero & Timeline Redesign:** Added Netflix-style animated 5-second progress bar on Spotlight Hero and redesigned Universal Media Timeline with poster title cards, spine nodes, KPI strip, and event-kind filters.
- **CI & Tooling:** Wired Playwright E2E and Android Gradle build/unit-test jobs into `.github/workflows/ci.yml` and updated Electron Windows schema verification to v10.

## [1.8.0] — 2026-12-25
- **Offline Local Poster Cache:** Added SSRF-safe SHA-256 disk poster cache (`GET /api/posters`) on Desktop/Web (`userData/posters/`) and a 150 MB Coil disk cache on Android (`MLockerApp.kt`).
- **Expanded Poster Sources & Faster Search:** Added key-free **AniList GraphQL** and **Jikan (MAL)** providers for Anime/Manga on both Web and Android, added **iTunes TV Shows** (`600×900` portrait), fixed `media=movie&entity=movie` on Apple movie search, added 3.5s per-provider timeouts + 5-min TTL search caching, adopted posters from duplicate provider hits, and enabled automatic cover hunting for items stored with `posterUrl: null`.
- **Faster Parallel Enrichment:** `POST /api/media/enrich` now enriches any item without a poster (not just 3 legacy import formats) at `BATCH = 10` in parallel.
- **Diagnostics & Repo Polish:** Added privacy-safe `GET /api/diagnostics` + `Settings → Diagnostics` copy button, Playwright smoke test spec (`tests/e2e/smoke.spec.ts`), `LICENSE`, `CONTRIBUTING.md`, GitHub issue templates, and `package.json` `author`/`description` metadata.

## [1.7.0] — 2026-12-24
- Shareable PNG cards (`1080×1080` Square & `1080×1920` Story) for Taste DNA & Top 10.
- 3-step First-Run Onboarding Wizard for empty libraries.
- Atomic Duplicate Merge (`Settings → Duplicate Merge`, `GET /api/media/duplicates`, `POST /api/media/merge`).
- Swipeable 5-second Spotlight carousels on Desktop/Web and Android (`HorizontalPager`).

## [1.6.0] — 2026-12-24
- **Midnight Amber** redesign with 5 selectable color palettes (`Settings → Customization`) across Desktop/Web and Android.
- Muted category colors following the 70–25–5 rule.
- Editorial Spotlight Hero, horizontal snap carousels, ambient Title Detail backdrops, and interactive `docs/index.html`.

## [1.5.0] — 2026-12-24
- Dedicated full-page `/settings` route, username-only sidebar footer, Android `Explore` suite parity (Taste, Discover, Backlog, Timeline, optional Achievements).
- Removed Wrapped, Calendar, and Franchises routes while preserving SQLite tables untouched.

## [1.4.0 – 1.4.3] — 2026-12-24
- Username + password sign-in (with change username/password keeping sessions valid).
- Fixed Taste Profile weighted archetype scoring & true `%` genre share, and Backlog mood/keyword matching.

## [1.3.0] — 2026-12-24
- Android 1+2+3+4 tracking suite (In-App Reader, Custom Tabs, Usage Tracking, Share-to-MLocker) + Home Widget, universal imports, Command Palette (`Ctrl+K`), Smart Collections, and local ecosystem modules.
