# Media Locker — Universal Media Tracker

A warm, dark, editorial-style personal archive to track Movies, TV Shows, Anime, Manga, Games, and Novels/Books in one unified space — available as a standalone Electron desktop app and a Next.js web application.

---

## Features

- **6 Supported Media Types**: Movies (iTunes Search), TV Shows (TVMaze), Anime (Kitsu API), Manga (Kitsu API), Novels/Books (Open Library), and Video Games (Steam API & manual).
- **Desktop Application (Electron)**: Dedicated Electron shell with single-instance lock and system menu integration.
- **Zero API Keys Required**: Seamlessly integrates with open, free public APIs without requiring any third-party developer tokens.
- **Interactive In-Progress Shelf**: One-click quick steppers (`+1 Ep`, `+1 Ch`, `+1h`) on the command center dashboard with auto-completion recognition.
- **Analytics & Stats Intelligence**: Real-time media type distribution bars, score statistics, playtime summaries, and Hall of Fame showcase.
- **Custom Collections & Curations**: Group media into curated sets (e.g. "Studio Ghibli Masterpieces", "Top Sci-Fi Novels").
- **Universal Search & Fast Entry**: Live search across 6 media categories with instant additions directly to your library.
- **Local-First SQLite Database**: All data lives in a local SQLite file via Prisma ORM — nothing is sent to a cloud service.
- **Secure Auth**: NextAuth v5 credentials with secure bcrypt password hashing and strict relational tenant isolation.

---

## Tech Stack

- **Web Framework**: Next.js 16 (App Router + Webpack)
- **Desktop Shell**: Electron 45 + Electron Builder
- **Database**: SQLite via Prisma Client 6
- **Auth**: NextAuth v5 (Credentials with bcrypt)
- **Data Visualization**: Recharts
- **Styling**: Vanilla CSS design tokens (warm dark palette, single brass accent)
- **Metadata Sources (no API keys)**: iTunes Search, TVMaze, Kitsu, Steam Store, Open Library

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

The installer ships only the built app, `prisma/schema.prisma`, and `prisma/migrations`. Your local
`prisma/dev.db`, `prisma/backups/`, `.env` files, and the Next.js build cache (`.next/cache`, `.next/dev`)
are excluded from packaging, and `tests/security/release-packaging.test.ts` fails if that ever regresses.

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

Everything lives in `%APPDATA%\Media Locker\`:

| File / folder | Contents |
|---|---|
| `mlocker.db` (or `dev.db` on older installs) | Your library, collections, sessions, and account. Plus `-wal` / `-shm` companion files. |
| `backups\` | Verified copies taken automatically before each database upgrade (last 5 kept). |
| `.auth-secret` | Random key that signs your local login session. |

- **Not encrypted.** The database is protected only by your Windows user-account permissions. Anyone with access to your Windows account or disk can read it. The login screen controls access to the app, not to the file.
- **Kept on uninstall.** Uninstalling leaves this folder in place. Delete it manually to remove your data.
- **Backing up.** Close the app, then copy the whole folder.
- **Network.** The app runs a local server bound to `127.0.0.1` only. The only outbound traffic is search/metadata requests to the providers listed above, plus the external links you open yourself.

### Desktop security

- Electron windows run with `contextIsolation: true`, `sandbox: true`, and `nodeIntegration: false`; the preload exposes only `openExternal` (http/https only) and `getAppVersion` via `window.electronAPI`.
- In-app navigation is restricted to the app's own origin; external links open in your default browser.
