# Changelog

All notable changes to Media Locker (MLocker) are documented here.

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
