# Media Locker — Universal Media Tracker

A warm, dark, editorial-style personal archive to track Movies, TV Shows, Anime, Manga, Games, and Novels/Books in one unified space — available as a standalone Electron desktop app and a Next.js web application.

---

## Features

- **6 Supported Media Types**: Movies (Wikipedia + iTunes), TV Shows (TVMaze + iTunes TV + Wikipedia), Anime (AniList + Jikan/MAL + Kitsu), Manga (AniList + Jikan/MAL + Kitsu), Novels/Books (Open Library + Apple Books + Wikipedia), and Video Games (Steam + Wikipedia, or manual).
- **Offline Poster Cache & Self-Healing Posters**: Downloaded posters are cached locally (Desktop/Web SHA-256 disk cache at `GET /api/posters`, Android 150 MB Coil cache). If a saved poster stops loading, Media Locker automatically hunts for the same title from another source and saves the new cover.
- **Desktop Application (Electron)**: Dedicated Electron shell with single-instance lock and system menu integration.
- **Zero API Keys Required**: Seamlessly integrates with open, free public APIs without requiring any third-party developer tokens.
- **Interactive In-Progress Shelf**: One-click quick steppers (`+1 Ep`, `+1 Ch`, `+1h`) on the command center dashboard with auto-completion recognition.
- **Analytics & Stats Intelligence**: Real-time media type distribution bars, score statistics, playtime summaries, and Hall of Fame showcase.
- **Custom Collections & Curations**: Group media into curated sets (e.g. "Studio Ghibli Masterpieces", "Top Sci-Fi Novels").
- **Universal Search & Fast Entry**: Live search across 6 media categories with instant additions directly to your library.
- **Export / Import**: Back up your whole library as a `.zip` (with a spreadsheet-friendly CSV) and restore it into any account without overwriting what's already there.
- **Up Next & Release Reminders**: The dashboard lists the next episode or chapter for what you're in the middle of, and reminds you when a title you're waiting for comes out.
- **Bookmark M Theme-Reactive Emblem**: Dynamically adapts its color across all 5 selectable palettes (Midnight Amber, Obsidian Blue, Forest Noir, Burgundy Cinema, Graphite Minimal) on Desktop, Web, Android, and GitHub Pages.
- **Custom Collections, Ranked Lists & Exports**: Drag-and-drop manual ordering (plus accessible arrows), shareable Collection PNG cards (`1080×1080` / `1080×1920`), and Markdown / HTML list exports.
- **Progress History Log & Recap Cards**: Automatic date-stamped episode, chapter, hour, and status logs (SQLite v10), plus shareable Monthly / Yearly Recap PNG cards on `/stats`.
- **Scheduled Local Backups & Quick-Log Hotkey**: Daily/weekly rolling `.zip` snapshots in Settings (Desktop), Duplicate Merge dry-run previews, and a global `Ctrl+Shift+M` Quick-Log mini-window.
- **Bulk Actions**: Select several titles in the library and change their status, add/remove tags, favourite them, add them to a list or remove them in one go.
- **Tracked-Time Stats**: A calendar of observed active time, weekly totals, streaks and your most-tracked titles.
- **Import from Letterboxd, Goodreads and MyAnimeList**: Drop in their export files; covers and details are filled in afterwards from the free catalogues.
- **Recommendations & 10 Taste Archetypes**: Suggestions drawn from the genres you rate highly, plus 10 distinct personality archetypes (including *The Competitor* for sports) and `.zip`/`.json` offline friend comparison.
- **Android Companion & Local-Only 1+2 Mobile Sync**: Native Kotlin + Jetpack Compose Android app in [`android/`](android/) with Room SQLite storage, QR code pairing, SPKI-pinned LAN TLS + mDNS instant Wi-Fi sync, optional AES-256-GCM `.mlsync` Syncthing folder deltas, and automatic GitHub Releases self-updater (zero central cloud server).
- **Browser Extensions (Chromium & Firefox)**: Counts time continuously while the active tab is on any saved site (no constant mouse/keyboard input needed for movies or shows). Supports Chrome/Edge/Brave 120+ and Firefox 121+. See [Browser extension](#browser-extension).
- **Automatic Updates (desktop)**: The Windows app checks GitHub Releases and installs new versions when you're ready.
- **100% Local-First SQLite Database**: All data lives locally on your system in SQLite via Prisma ORM — nothing is synced or saved to any remote server.
- **Secure Auth**: NextAuth v5 credentials with secure bcrypt password hashing and strict relational tenant isolation.

---

## Tech Stack

- **Web Framework**: Next.js 16 (App Router + Webpack)
- **Android Companion App**: Native Android (Kotlin, Jetpack Compose, Material 3, Room SQLite, OkHttp SPKI pinning, CameraX + ML Kit QR scanner, WorkManager)
- **Desktop Shell**: Electron 45 + Electron Builder
- **Database**: SQLite via Prisma Client 6
- **Auth**: NextAuth v5 (Credentials with bcrypt)
- **Data Visualization**: Recharts
- **Styling**: Vanilla CSS design tokens (warm dark palette, single brass accent)
- **Metadata Sources (no API keys)**: AniList GraphQL, Jikan (MAL), Kitsu, iTunes Search (movies, TV shows, and Apple Books), TVMaze, Steam Store, Open Library, Wikipedia

---

## Desktop Application (Electron)

Media Locker is fully packaged with Electron, featuring a single-instance lock, context isolation, and automatic SQLite database provisioning in the user's local application data directory.

### Running Desktop in Development

```bash
# Starts Next.js and launches the Electron desktop window with live reload
npm run electron:dev
```

### Packaging & Distribution

```bash
# Unpacked directory build for local testing (outputs to dist/win-unpacked)
npm run electron:pack

# Full standalone Windows installer (NSIS .exe installer in dist/)
npm run electron:dist
```

The build uses Next's `output: "standalone"`. `npm run electron:prepare` builds the app and then
runs `scripts/prepare-standalone.mjs`, which copies the static assets into `.next/standalone` and
deletes the `.env` files Next copies there. electron-builder's `afterPack` hook
(`scripts/after-pack.cjs`) then places that folder in `resources/standalone`. The installer ships
only that traced server (~2,300 files instead of ~20,000 loose `node_modules` files, which made
installs very slow), the Electron main process, `prisma/schema.prisma`, and `prisma/migrations`.
Your local `prisma/dev.db`, `prisma/backups/`, `.env` files, and the Next.js build cache are never
packaged, and `tests/security/release-packaging.test.ts` fails if that ever regresses.

`npm start` (`next start`) still works for the web version but prints a warning about standalone
output; that's expected.

---

## Web Application Getting Started

```bash
# 1. Install dependencies
npm install

# 2. Push database schema
npx prisma db push

# 3. Seed sample data (optional)
node --env-file=.env seed.mjs

# 4. Start development server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## Architecture & Persistence

- **Development Mode**: Connects directly to `prisma/dev.db` in the repository (or `DATABASE_URL`).
- **Packaged Desktop Mode**: Creates the database in `app.getPath("userData")` on first launch and upgrades it with an embedded migration runner, so data persists across restarts and updates.

### Where your desktop data is stored (Windows)

Everything lives in `%APPDATA%\media-locker\`:

| File / folder | Contents |
|---|---|
| `mlocker.db` (or `dev.db` on older installs) | Your library, collections, sessions, and account. Plus `-wal` / `-shm` companion files. |
| `backups\` | Verified copies taken automatically before each database upgrade (last 5 kept). |
| `.auth-secret` | Random key that signs your local login session. |

- **Not encrypted.** The database is protected only by your Windows user-account permissions. Anyone with access to your Windows account or disk can read it. The login screen controls access to the app, not to the file.
- **Kept on uninstall.** Uninstalling leaves this folder in place. Delete it manually to remove your data.
- **Backing up.** Use **Export** (below), or close the app and copy the whole folder.
- **Network.** The app runs a local server bound to `127.0.0.1` only. Outbound traffic is search/metadata requests to the providers listed above, update checks against GitHub Releases, and the external links you open yourself. All library and session data stays strictly local on your system.

### Exporting and importing your library

Open **Settings** (the gear button next to your account) and go to **Your data**.

- **Export as .zip** downloads `mlocker-export-YYYY-MM-DD.zip` with everything in your account: library items with status, ratings, progress, reviews, and links, plus collections, tracked sessions, and tracking preferences. Inside are JSON files that MLocker reads back, a `library.csv` you can open in any spreadsheet app, and a `README.txt`. The zip is **not encrypted**, so keep it somewhere private.
- **Choose .zip file** (or **Import .zip** at the top of **My Library**) imports an export into the account you're signed in to, for example a new account on another device or a replacement for one you can't log into. First it shows a preview of exactly what will be added, and nothing changes until you click **Import**.
- Importing **only adds**. Items you already have (matched by source ID, or by type, title, and year) are left untouched. Collections are matched by name. Sessions already present are skipped. Importing the same file twice won't create duplicates.
- Every record is validated. Invalid records and unsafe links are skipped and listed in the result. Record IDs inside the file are ignored, so an import can never touch another account's data. Uploads are limited to 25 MB, and archives that expand past 128 MB are rejected.

**Locked out of an account?** If you've forgotten an account's password but still have the database file, you can export that account without signing in. This requires a clone of this repo with `npm install` done. The script copies the database first and never modifies it:

```powershell
# See which accounts the file contains (newer installs use mlocker.db instead of dev.db)
npx vite-node scripts/export-account.ts --db "$env:APPDATA\media-locker\dev.db" --list
# Write that account's export (same format as the Export button)
npx vite-node scripts/export-account.ts --db "$env:APPDATA\media-locker\dev.db" --email you@example.com --out recovered.zip
```

Then sign in to the account you want to use and import `recovered.zip` from **Settings → Your data**.

### Desktop security

- Electron windows run with `contextIsolation: true`, `sandbox: true`, and `nodeIntegration: false`; the preload exposes only `openExternal` (http/https only) and `getAppVersion` via `window.electronAPI`.
- In-app navigation is restricted to the app's own origin; external links open in your default browser.

---

## Browser extension

The extension in [`extension/`](extension/) is a Manifest V3 companion for Chrome, Edge and other Chromium browsers (version 120 or later). It records **observed active time**: time a tab on one of your saved sites was the active tab of a focused window while you weren't idle. It is not proof that you watched or read every second.

- **Install:** download `media-locker-extension-<version>.zip` from the [latest release](https://github.com/AryanTechie-007/MLocker/releases/latest), unzip it, open `chrome://extensions`, turn on **Developer mode** and choose **Load unpacked**.
- **Pair:** in Media Locker open **Settings → Browser extension → Pair a browser**, then enter the address and the one-time code in the extension's settings. The code works once and expires after 10 minutes.
- **Sites:** the extension only asks for access to the sites saved as links on your titles, and only when you allow it. It never reads page content, keystrokes or your browsing history, and URLs of other sites are never stored or sent.
- **Control:** pause tracking from the toolbar popup, or remove the browser in Media Locker's settings, which stops its token immediately.
- **Desktop app & offline queue:** closing the desktop window minimizes Media Locker to the system tray by default so live tracking and mobile sync stay active. If Media Locker is fully quit or unreachable, the extension buffers active sessions locally and syncs them automatically when the app opens next.

