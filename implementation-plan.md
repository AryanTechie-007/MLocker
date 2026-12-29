# MLocker Implementation Plan

**Project:** [AryanTechie-007/MLocker](https://github.com/AryanTechie-007/MLocker)  
**Status:** Active — v6.3.0 (Library-Sized 180×270 Graph Poster Nodes & All Titles Visible)  
**Product decisions:** Web + desktop + Android; automatic activity tracking; local-first storage with optional future cloud synchronisation; full theme & background customization preserved across all UI overhauls.

---

## Current Project Position

**Current position (v3.10.0, 2026-12-27):** Completed **Milestone 6.1 — Stabilization & Migration Readiness**: enabled Android Room schema exports (`exportSchema = true`, KSP `room.schemaLocation`, explicit `ALL_MIGRATIONS` registry with no destructive fallback), verified Desktop v1→v10 upgrade paths with `migrations-v10.test.ts`, patched critical/moderate production dependency advisories (`next`, `eslint-config-next`, `fflate`), added opt-in cursor/offset pagination on `GET /api/media` and client-side Library paging, replaced blind `.slice(0, 80)` AI assistant context with relevance scoring, refreshed `docs/privacy.html` and `AGENTS.md`, and locked in the v4.0–v5.0 roadmap below. See [CHANGELOG.md](file:///CHANGELOG.md).

**Earlier:** Milestones 0 through 4 are complete, verified, and formally accepted by the project owner. **Milestone 4 — External Source Manager & Link Launcher** has received **formal project owner acceptance and approval**. **Milestone 5 — Session Engine** is now **formally authorized** to begin planning and architectural design.

The Milestone 4 implementation report ([`test-results/milestone-4-implementation-report.md`](file:///test-results/milestone-4-implementation-report.md)), readiness review ([`test-results/milestone-4-readiness-and-plan.md`](file:///test-results/milestone-4-readiness-and-plan.md)), and final acceptance report ([`test-results/milestone-4-final-acceptance-report.md`](file:///test-results/milestone-4-final-acceptance-report.md)) are complete and approved.

Verified evidence preserved:
- **Review Branch:** `review/milestone-4-external-sources`
- **Latest Reviewed Commit:** `3f89d1ae63e4a9b3a558cdd5e0c3b6a7c2c09109`
- **Draft Pull Request:** [#1 (review/milestone-4-external-sources -> main)](https://github.com/AryanTechie-007/MLocker/pull/1)
- **Remote CI Run:** [44696686169](https://github.com/AryanTechie-007/MLocker/actions/runs/44696686169) (Linux: Success, Windows: Success)
- **Automated Tests:** 22 test files, 295 automated tests passing with zero failures, `npx tsc --noEmit` clean (0 errors), `npm run lint` clean (0 errors), and Next.js production build (`npm run build`) passing.

> [!NOTE]
> **Historical milestone records below (Milestones 0–5) are preserved for audit traceability.** For current v1.8.0 status, see Sections 11–12 and [CHANGELOG.md](file:///CHANGELOG.md).

---

## 1. Product direction

MLocker should evolve into a cross-platform personal media library that helps users organise media, launch their own chosen external sources, automatically record supported activity sessions, and view their consumption history.

### Confirmed decisions

| Decision | Direction |
|---|---|
| **Platforms** | Both web and desktop |
| **Tracking** | Automatic, for supported sources |
| **Storage** | Local-first with optional cloud sync |
| **External content** | User-configured links; MLocker does not host or distribute media |

### Product principles

1. Preserve and improve the existing application. Do not rewrite it without a demonstrated technical reason.
2. Keep the six intended media categories coherent: Movies, TV Shows, Anime, Manga, Games, and Books/Novels.
3. Make the tracking engine independent of any one tracking integration.
4. Treat session time as observed active time, not proof that content was actually watched or read.
5. Keep user data private, scoped to the correct account, and exportable.
6. Build incrementally, with tests and working vertical slices at every milestone.

---

## 2. Current-codebase constraints and baseline audit resolutions

The repository has an existing Next.js/React web application, Electron desktop application, Prisma data layer, and SQLite setup. Retain these foundations unless implementation evidence shows they are unsuitable.

The baseline source audit identified the following items, with their verified resolution status:

- **Unauthenticated requests guest fallback:** Resolved in Milestone 1 (`src/lib/get-user.ts` returns typed 401 Unauthorized; zero guest fallback).
- **Collection-item cross-user association IDOR:** Resolved in Milestone 1 (`src/app/api/collections/[id]/route.ts` enforces dual-ownership validation).
- **Electron database clean-install provisioning & migrations:** Resolved in Milestones 2 & 2.1 (canonical migration `20261119000000_init`, zero-CLI embedded runner, single source of truth, fail-safe backups, strict legacy validation).
- **API payload validation:** Resolved in Milestone 1 (`src/lib/domain/validation.ts` pure domain Zod schemas for all mutations and queries).
- **Publicly embedded credentials & fallback secrets:** Resolved in Milestone 1 (committed TMDB key removed; dynamic 32-byte desktop secret).
- **Manga and Novel support incomplete:** Target for Milestone 3 (search providers, unified search, library filters, detail pages, category progress).
- **Add/Edit modal state stale on item change:** Resolved in Milestone 1 (form state resets during render upon item switch).
- **Search request cancellation & debounce:** Target for Milestone 3.
- **Statistics aggregation in database:** Target for Milestone 8.
- **Aggregate time fields vs session tracking:** Target for Milestone 5.

---

## 3. Target architecture

### 3.1 Clients

**Web client**
- Continue using Next.js and React.
- Read and write account data through authenticated backend APIs.
- Support library management, source registration, launching, session history, analytics, and sync status.
- Do not attempt to inspect unrelated browser tabs; normal web pages cannot do this.

**Desktop client**
- Continue using Electron.
- Use a local SQLite database as the primary working copy.
- Support offline library access and queued changes.
- Launch external URLs through the system browser.
- Provide a secure, narrow IPC surface between renderer and main process.
- Keep the database under Electron's application user-data directory, not in a fragile packaged-resource path.

**Browser extension**
- Build a Chromium-compatible extension first, using the WebExtension API where practical.
- Track only user-registered sources and only after explicit permission.
- Detect supported tab activation, focus and idle signals.
- Send minimal activity events to the desktop companion or authenticated backend.
- Do not collect unrelated browsing history, page contents, passwords, form inputs, or credentials.

### 3.2 Backend and persistence

| Layer | Technology |
|---|---|
| Web and API | Existing Next.js application |
| ORM | Existing Prisma |
| Desktop persistence | SQLite |
| Cloud persistence | PostgreSQL |
| Validation | Zod |
| Charts | Existing Recharts setup, if still appropriate |
| Browser activity | WebExtension API |
| Desktop bridge | Electron IPC plus authenticated loopback bridge, if required |

The desktop and cloud databases are separate stores. **Do not synchronise SQLite database files.** Synchronise versioned records and changes through authenticated APIs.

The cloud service should be optional for local-only use. The web application requires cloud access; the desktop application must remain useful offline.

### 3.3 Logical architecture

```text
Web client ───────────────┐
                          ├── Authenticated Next.js API ── PostgreSQL
Electron desktop ─────────┘             ▲
    │                                   │
    ├── Local SQLite                    │
    ├── External browser launcher       │
    └── Secure local bridge ◄── Browser extension
                                       │
                              Activity events
                                       │
                              Session engine
```

The session engine must accept events from multiple providers in the future. The browser extension is one event producer, not the owner of session logic.

---

## 4. Core data model

Adapt names and relations to the existing Prisma schema. Do not paste these sketches blindly; inspect current `UserMedia` and user relations first.

### 4.1 `MediaSource`
Represents a user-configured external destination attached to one media-library entry.

Suggested fields:
- `id`
- `userMediaId`
- `name`
- `url`
- `normalizedDomain`
- `sourceType`
- `createdAt`
- `updatedAt`
- optional URL matching configuration, designed conservatively

Requirements:
- A media item can have multiple sources.
- A source must belong to a media item owned by the same user.
- Only `http` and `https` URLs should be accepted; prefer HTTPS.
- Reject dangerous protocols such as `javascript:`, `data:`, and `file:`.
- Never treat a user-provided URL as trusted HTML or executable content.

### 4.2 `ConsumptionSession`
Represents a bounded period of detected activity.

Suggested fields:
- `id`
- `userMediaId`
- optional `sourceId`
- optional `deviceId`
- `startedAt`
- optional `endedAt`
- `durationSeconds`
- `trackingMethod`
- `status`
- `createdAt`
- `updatedAt`

Use UTC timestamps. Store duration as a derived or periodically updated value with clear rules. Prevent negative durations and overlapping duplicate sessions caused by retries.

### 4.3 `ActivityEvent`
Append-oriented event log for recoverability and diagnostics.

Suggested event types:
- `TAB_ACTIVATED`
- `TAB_DEACTIVATED`
- `WINDOW_FOCUSED`
- `WINDOW_BLURRED`
- `IDLE`
- `ACTIVE`
- `HEARTBEAT`
- `SOURCE_MATCHED`
- `EXTENSION_DISCONNECTED`

Store only the minimum event metadata needed to reconstruct a session. Apply retention limits so this does not become an unnecessary browsing-history database.

### 4.4 `Device`
Identifies a desktop installation or paired extension installation.

Suggested fields:
- `id`
- `userId`
- `deviceType`
- `displayName`
- `createdAt`
- `lastSeenAt`
- `revokedAt`

Use revocable, scoped device credentials. Do not give an extension the user's normal long-lived web session cookie or broad account credentials.

### 4.5 `SyncMetadata` / local outbox
Track pending local mutations and server revisions.

Suggested fields:
- record/entity type
- record ID
- operation type
- local revision
- server revision
- queued timestamp
- retry count
- last error
- idempotency key

Use deletion tombstones so a deleted record does not reappear after another device syncs stale data.

### 4.6 Legacy aggregate fields
Do not abruptly remove existing `hoursPlayed` or similar fields. During migration, preserve compatibility and gradually treat session records as the source of truth:

`totalActiveTime = sum(valid session durations)`

A cached aggregate may be maintained for performance, but it must be rebuildable from sessions.

---

## 5. Tracking behaviour and privacy

### 5.1 What automatic tracking can reliably claim
The first release can detect that a registered source was active in a supported browser context. It cannot generally prove that the user watched a video or read a page.

Use the label **Active session time** or **Tracked activity time**, not verified watch/read time.

### 5.2 Session rules
- A source becomes eligible only when it matches a source explicitly registered by the user.
- Accumulate time only while the relevant tab/window is active and the user is not idle, to the extent the platform exposes those signals.
- Pause when the tab loses focus or the user becomes idle.
- Use periodic heartbeats (initial target: 15–30 seconds).
- Treat missing heartbeats as interruption/disconnection, not proof that activity continued.
- Recover or close orphaned sessions after crashes/restarts.
- Make thresholds configurable and document platform limitations.
- Avoid duplicate sessions when the extension retries an event.
- Provide a visible tracking indicator and global pause/disable control.

### 5.3 Progress tracking
Do not infer episode, chapter, page, or video progress from elapsed time alone.

For the MVP:
- Automatically record active sessions.
- Allow manual progress updates.
- Add content-level progress integrations only for services where a reliable and permitted integration is available.
- Keep manual corrections possible and record progress history.

### 5.4 Privacy and security
- Explicitly request extension permissions and explain why each is needed.
- Track only registered sources.
- Do not collect page text, credentials, form data, unrelated URLs, or general browsing history.
- Minimise stored URL data; prefer domain and approved matching patterns where possible.
- Provide pause, disconnect, delete-session, and data-export controls.
- Validate every extension event on the receiving side.
- Authenticate local bridge requests and restrict them to loopback.
- Validate message origin and extension identity.
- Do not expose Node.js APIs to the Electron renderer.
- Never open arbitrary protocols through Electron's external launcher.

---

## 6. Local-first cloud synchronisation

### 6.1 Behaviour
1. Desktop writes to SQLite first.
2. A local outbox records mutations in the same transaction where possible.
3. When online, the client sends queued changes to the authenticated API.
4. The server validates ownership and applies changes to PostgreSQL.
5. The client records the returned server revision and clears acknowledged outbox entries.
6. Other clients fetch changes since their last known revision.
7. Web reads and writes cloud data through the API.

### 6.2 Conflict policy for the first release
- Merge independent record changes.
- Use explicit deletion tombstones.
- Use last-write-wins for simple scalar fields initially, based on server-accepted timestamps/revisions rather than untrusted client clocks alone.
- Keep sessions append-oriented and use idempotency keys.
- Do not silently discard conflicting progress changes; preserve enough history to resolve or inspect them.
- Make sync retries safe and idempotent.

### 6.3 Sync UX
Expose:
- Online/offline state
- Last successful sync time
- Pending changes count
- Sync error with retry action
- Device list and revoke controls
- Clear local-only versus cloud-synced status

Cloud sync must be optional for desktop users. Do not imply that web access is available without a cloud account.

---

## 7. Implementation milestones

Work in small pull requests. Each milestone must be reviewed and tested before the next one begins.

### Milestone 0 — Repository baseline [COMPLETE]
**Status:** Complete  
**Implementation commits:** `dfbced7`, `3b6bc20`, `d98f48b`, `d547ea4`, [`870543a`](https://github.com/AryanTechie-007/MLocker/commit/870543a152d113ae8a0e08f0a0c4f82875b2258a) (feat(ci): add Vitest test runner, GitHub Actions CI workflow, baseline unit tests, and component audit reports)  
**Verification:** Baseline quality checks executed; Vitest suite and GitHub Actions CI workflow (`.github/workflows/ci.yml`) established.

**Tasks**
- [x] Inspect the current default branch and recent commits.
- [x] Confirm package scripts, runtime versions, Prisma schema, API routes, Electron packaging and CI configuration.
- [x] Run the existing lint, typecheck, build and test commands where available.
- [x] Record existing failures before making changes.
- [x] Confirm which audit findings still reproduce.

**Acceptance criteria**
- [x] A baseline report exists.
- [x] Existing commands and failures are documented.
- [x] No unrelated refactor is bundled into the baseline.

### Milestone 1 — Security and application stability [COMPLETE]
**Status:** Complete  
**Implementation commit:** [`2b933d5c089913ce7a139372f3d4329fdb1df986`](https://github.com/AryanTechie-007/MLocker/commit/2b933d5c089913ce7a139372f3d4329fdb1df986)  
**Documentation commit:** [`a95d3bc650e4175bdf447a1515bb55c1b69165b4`](https://github.com/AryanTechie-007/MLocker/commit/a95d3bc650e4175bdf447a1515bb55c1b69165b4)  
**Verification report:** [`test-results/milestone-1-security-report.md`](file:///test-results/milestone-1-security-report.md)  
**CI verification:** GitHub Actions Run [44519584927](https://github.com/AryanTechie-007/MLocker/actions/runs/44519584927) (`status: completed` / `conclusion: success`, 60/60 tests passing across 5 suites).

**Tasks**
- [x] Remove shared unauthenticated guest identity from public web request paths (`src/lib/get-user.ts`).
- [x] Reject unauthenticated requests with typed 401 Unauthorized (`code: "UNAUTHORIZED"`).
- [x] Enforce ownership on every media, collection, source, and session operation.
- [x] Fix collection-to-media cross-user association with dual-ownership verification.
- [x] Add pure domain Zod validation to write APIs (`src/lib/domain/validation.ts`).
- [x] Validate enum values, numeric bounds, progress ranges and required fields.
- [x] Remove hardcoded API keys and predictable fallback secrets; generate dynamic 32-byte desktop secrets.
- [x] Fix modal state resets during render when selected item changes.
- [x] Add regression tests for authorization, tenant isolation, and input validation.

**Acceptance criteria**
- [x] Two test accounts cannot read or mutate each other's records.
- [x] Unauthenticated web requests cannot fall into one shared library.
- [x] Cross-user collection/media association is rejected (HTTP 404).
- [x] Invalid payloads return safe 4xx structured responses.
- [x] No secret is required to be committed to the repository.

### Milestone 1.1 — Residual security fixes [COMPLETE]
**Status:** Complete  
**Implementation commit:** [`5e14af180d710e1b285657be0644c1cd331a82ca`](https://github.com/AryanTechie-007/MLocker/commit/5e14af180d710e1b285657be0644c1cd331a82ca)  
**Verification advisory:** [`test-results/credential-rotation-advisory.md`](file:///test-results/credential-rotation-advisory.md)

**Tasks**
- [x] Enforce tenant-safe read queries filtering strictly by `session.userId`.
- [x] Add Electron IPC test suite covering channel whitelisting and argument validation (`tests/security/electron-ipc.test.ts`).
- [x] Add modal state reset test suite (`tests/unit/modal-state-reset.test.ts`).
- [x] Publish credential rotation advisory for previously exposed development keys.

**Acceptance criteria**
- [x] Tenant-safe reads verified across all collections and media queries.
- [x] Electron IPC security verified with 10 automated unit tests.
- [x] Modal state synchronization verified with automated tests.

### Milestone 1.2 — Electron navigation security [COMPLETE]
**Status:** Complete  
**Implementation commit:** [`c208385ec85e5757217b2afe1e89fbebb693563f`](https://github.com/AryanTechie-007/MLocker/commit/c208385ec85e5757217b2afe1e89fbebb693563f)  
**Documentation commit:** [`9369ea6e492b45e9985923984d4715b7fb582372`](https://github.com/AryanTechie-007/MLocker/commit/9369ea6e492b45e9985923984d4715b7fb582372)  
**Verification report:** [`test-results/milestone-1.2-electron-navigation-report.md`](file:///test-results/milestone-1.2-electron-navigation-report.md)

**Tasks**
- [x] Unify navigation handlers in `electron/ipc-handlers.js` (`handleWindowOpen`, `handleWillNavigate`).
- [x] Deny child window creation unconditionally (`action: "deny"`).
- [x] Delegate external `http:` and `https:` URLs to system default browser via `shell.openExternal`.
- [x] Block dangerous schemes (`file:`, `javascript:`, `data:`, `smb:`, custom protocols).
- [x] Add 16 automated tests in `tests/security/electron-navigation.test.ts`.

**Acceptance criteria**
- [x] Zero child windows can be opened by renderer content.
- [x] Untrusted or dangerous schemes cannot execute through the system shell.

### Milestone 1.2.1 — Protocol allowlist correction [COMPLETE]
**Status:** Complete  
**Implementation commit:** [`856538c42f6a46039ae0db6edf8c7b72b2f4d0fe`](https://github.com/AryanTechie-007/MLocker/commit/856538c42f6a46039ae0db6edf8c7b72b2f4d0fe)  
**Documentation commit:** [`25f7835bb1d60c768094ad32688ee96ad6169fc5`](https://github.com/AryanTechie-007/MLocker/commit/25f7835bb1d60c768094ad32688ee96ad6169fc5)  
**Verification report:** [`test-results/milestone-1.2-electron-navigation-report.md`](file:///test-results/milestone-1.2-electron-navigation-report.md) (Section 5)  
**CI verification:** GitHub Actions Run [44525905345](https://github.com/AryanTechie-007/MLocker/actions/runs/44525905345) (`status: completed` / `conclusion: success`, 93/93 tests passing across 8 suites).

**Tasks**
- [x] Re-order security checks in `handleWillNavigate()` to enforce the strict protocol allowlist (`http:`, `https:`) **before** origin comparison.
- [x] Block same-origin `blob:` and `filesystem:` schemes from in-window navigation.
- [x] Add 4 edge-case regression tests (expanding the navigation suite to 20 tests).

**Acceptance criteria**
- [x] Non-HTTP/HTTPS protocols cannot navigate in-window even if their parsed origin matches localhost.
- [x] CI passes with all 93 tests green.

### Milestone 2 — Database and desktop reliability [COMPLETE]
**Status:** Complete  
**Implementation commit:** [`1b1481fa512ddb506dbbba07bca0bc4225602496`](https://github.com/AryanTechie-007/MLocker/commit/1b1481fa512ddb506dbbba07bca0bc4225602496)  
**Follow-up commits:** [`5c794cbca63d3003cee8174aeb5a4ccaa29323e6`](https://github.com/AryanTechie-007/MLocker/commit/5c794cbca63d3003cee8174aeb5a4ccaa29323e6) (CI Node 24 update), [`8c12fe489a4d64b86fa207a28dab326883700286`](https://github.com/AryanTechie-007/MLocker/commit/8c12fe489a4d64b86fa207a28dab326883700286) (cross-platform test blocker)  
**Documentation commit:** [`aebf1a4d9c24fa6231c3ce8f6afd45ddf471cd3e`](https://github.com/AryanTechie-007/MLocker/commit/aebf1a4d9c24fa6231c3ce8f6afd45ddf471cd3e)  
**Verification report:** [`test-results/milestone-2-database-report.md`](file:///test-results/milestone-2-database-report.md)  
**CI verification:** GitHub Actions Run [44532724671](https://github.com/AryanTechie-007/MLocker/actions/runs/44532724671) (`status: completed` / `conclusion: success`, 109/109 tests passing across 9 suites).

**Tasks**
- [x] Add Prisma migrations for all supported environments (`prisma/migrations/20261119000000_init`).
- [x] Move desktop database storage to Electron's user-data directory (`app.getPath('userData')`).
- [x] Implement first-launch database creation and migration via zero-CLI embedded migrator.
- [x] Handle migration failure with atomic transaction rollback and automatic backup restoration.
- [x] Verify packaged application includes required Prisma engine/runtime assets (`node_modules/.prisma/**/*`).
- [x] Test clean installation, upgrade, restart and backup/restore on a machine without a development database.

**Acceptance criteria**
- [x] A clean desktop install creates a usable database.
- [x] Existing user data survives an application upgrade.
- [x] The application does not depend on a developer's local `prisma/dev.db`.
- [x] Database migration and recovery steps are documented in `test-results/milestone-2-database-report.md`.

### Milestone 2.1 — Database lifecycle corrective audit [COMPLETE]
**Status:** Complete  
**Implementation commits:**
- [`fc8f6b376c1f6a9404aae30d42ea6011b9ff0aac`](https://github.com/AryanTechie-007/MLocker/commit/fc8f6b376c1f6a9404aae30d42ea6011b9ff0aac) (core corrective audit: single migration source of truth, authentic SHA-256 checksums, fail-safe backups with rollback, test DB isolation, shutdown sequencing engine)
- [`30033d295f58e7fee93d66b8631360d50f9e9411`](https://github.com/AryanTechie-007/MLocker/commit/30033d295f58e7fee93d66b8631360d50f9e9411) (strict structural legacy validation for foreign keys, unique indexes, and Windows Electron CI job)
- [`74a60decde3f813cbfbfb1e02dcb1744be216f99`](https://github.com/AryanTechie-007/MLocker/commit/74a60decde3f813cbfbfb1e02dcb1744be216f99) (complete SQLite column definition validation, semantic default equivalence, and verified graceful Windows Electron shutdown in CI)  
**Documentation commits:** [`23470037391f08cec829a06dc5539e8464a49fcd`](https://github.com/AryanTechie-007/MLocker/commit/23470037391f08cec829a06dc5539e8464a49fcd), [`7264cf73326599cf213d917c615bad7fdbb229d3`](https://github.com/AryanTechie-007/MLocker/commit/7264cf73326599cf213d917c615bad7fdbb229d3), [`b16c159b6dc877832eb6f84f0c1694a88be793f6`](https://github.com/AryanTechie-007/MLocker/commit/b16c159b6dc877832eb6f84f0c1694a88be793f6), [`2e7560dfa43270993b3f2528081dd893421470d0`](https://github.com/AryanTechie-007/MLocker/commit/2e7560dfa43270993b3f2528081dd893421470d0), [`dbf044eee05f81a359dfd00ba402e8b31ccc453b`](https://github.com/AryanTechie-007/MLocker/commit/dbf044eee05f81a359dfd00ba402e8b31ccc453b)  
**Verification report:** [`test-results/milestone-2.1-corrective-report.md`](file:///test-results/milestone-2.1-corrective-report.md)  
**CI verification:** GitHub Actions Run [44569027391](https://github.com/AryanTechie-007/MLocker/actions/runs/44569027391) (`status: completed` / `conclusion: success`, 143/143 tests passing across 14 suites, dual-platform Ubuntu + Windows packaged Electron clean-install and verified graceful shutdown with exit code 0).

**Tasks**
- [x] Establish single migration source of truth (`prisma/migrations/20261119000000_init/migration.sql`), resolving divergent `updatedAt` defaults and using authentic SHA-256 checksums in `_prisma_migrations`.
- [x] Implement structural legacy schema validation enforcing foreign keys (`ON DELETE CASCADE`), unique indexes, primary keys, and complete column definitions (nullability and defaults with semantic SQLite equivalence).
- [x] Preserve safe upgrade paths for supported legacy databases legitimately omitting optional columns (`upgradeSupportedLegacySchema`).
- [x] Make backup operations fail-safe: abort migration on failed checkpoint/backup; staged non-destructive restoration with rollback.
- [x] Complete test database isolation in `tests/setup.ts` using worker-unique temporary databases in `os.tmpdir()`, leaving `prisma/dev.db` 100% untouched.
- [x] Implement strict Electron shutdown sequencing in `electron/shutdown.js` (server drain -> server close -> Prisma disconnect -> SQLite WAL checkpoint TRUNCATE).
- [x] Add dual-platform CI coverage in `.github/workflows/ci.yml` with verified packaged Windows Electron launch, database auto-provisioning, SQLite integrity check, and verified graceful shutdown (exit code 0).

**Acceptance criteria**
- [x] Single migration source of truth verified across CLI and Electron migrator.
- [x] Incompatible or corrupted legacy databases are safely rejected without modifying records.
- [x] Test execution does not modify developer's `prisma/dev.db`.
- [x] Windows packaged Electron runtime and graceful shutdown verified in CI.
- [x] All 143 unit and integration tests passing.

### Milestone 3 — Six media categories [COMPLETE & APPROVED]
**Status:** Complete & Formally Approved by User  
**Implementation commits:**
- [`3c886626e42d871d58089071d88c75d48caa3a03`](https://github.com/AryanTechie-007/MLocker/commit/3c886626e42d871d58089071d88c75d48caa3a03) (feature implementation: six categories, Open Library, Kitsu, UI tabs, modals, storefront links)
- [`4765c1d19fd1cdfa7b1d4650a1b52d09a87a4c05`](https://github.com/AryanTechie-007/MLocker/commit/4765c1d19fd1cdfa7b1d4650a1b52d09a87a4c05) (corrective: TMDb anime classification, eliminated ordinary TV/movie leakage, documentation alignment)  
- [`20967d63f5767c212077e5e4b46d159c9a3ce752`](https://github.com/AryanTechie-007/MLocker/commit/20967d63f5767c212077e5e4b46d159c9a3ce752) (documentation reconciliation)  
**Audit Report:** [`test-results/milestone-3-six-category-audit.md`](file:///test-results/milestone-3-six-category-audit.md)  
**Implementation Report:** [`test-results/milestone-3-implementation-report.md`](file:///test-results/milestone-3-implementation-report.md)  
**Acceptance Report:** [`test-results/milestone-3-final-acceptance-report.md`](file:///test-results/milestone-3-final-acceptance-report.md) (Formally Approved)  
**CI verification:** GitHub Actions Run [44593093753](https://github.com/AryanTechie-007/MLocker/actions/runs/44593093753) (`status: completed` / `conclusion: success`, 201/201 tests passing across 19 suites, dual-platform Ubuntu + Windows packaged Electron clean-install and verified graceful shutdown with exit code 0).  

**Implementation Tasks Completed:**
- [x] Add search providers for remaining categories (Kitsu for Anime/Manga, Open Library for Novels/Books, Steam for Games, TMDb/iTunes/TVMaze for Movies/TV).
- [x] Establish single canonical identifier `novel` across runtime and persistence; accept `book` as API-boundary alias and normalize `book` -> `novel` on input.
- [x] Retain existing chapter tracking (`readChapters`, `totalChapters`) for novels and manga without adding page tracking or database schema migrations.
- [x] Implement resilient anime search fallback: TMDb is primary; Kitsu is automatic fallback when TMDb key is missing, fails, or produces zero classified anime results.
- [x] Correct TMDb anime classification logic (`checkIsAnime`) and eliminate ordinary TV/movie fallback, guaranteeing ordinary non-anime titles are never returned as anime.
- [x] Rename `src/lib/api/jikan.ts` -> `src/lib/api/kitsu.ts` reflecting actual Kitsu API v3 integration while preserving backward compatibility with legacy `externalSource: "jikan"` database records.
- [x] Implement isolated, non-failing provider dispatches in `src/lib/api/unified-search.ts`: dedicated single-category routes and 6-way concurrent search for `all`.
- [x] Category-specific UI: progress trackers and metadata displays in `AddMediaModal.tsx`, `library/page.tsx`, and `media/[id]/page.tsx`.
- [x] Unified search across all six categories with type filtering in `search/page.tsx`, removing buggy modal popup on game selection.
- [x] Legal watch/read/play links per category in `WatchProviderBadge.tsx` (MangaDex, BookWalker, Crunchyroll, VIZ, Open Library, Goodreads, Google Books, Amazon Books, Steam, Epic, GOG, Xbox, PSN, Prime Video, Netflix, etc.).
- [x] Manual entry support for unlisted media in `AddMediaModal.tsx` for all six categories.
- [x] Comprehensive test coverage with 58 new tests across 5 suites (201 total repository tests, 0 failures in reported local verification).

**Files Created & Modified:**
- `src/lib/api/jikan.ts` -> `src/lib/api/kitsu.ts` (Renamed, added query guard & timeout)
- `src/lib/api/openLibrary.ts` (Created, Open Library book search provider)
- `src/lib/domain/validation.ts` (Modified, CanonicalMediaTypeEnum & MediaTypeEnum book->novel normalization)
- `src/lib/api/unified-search.ts` (Modified, dedicated dispatches, anime fallback, 6-way all search)
- `src/lib/api/tmdb.ts` (Modified, strict anime classifier, eliminated ordinary TV/movie leakage)
- `src/lib/api/types.ts` (Modified, documented active vs legacy external sources)
- `prisma/schema.prisma` (Modified, schema comment clarifying active vs legacy providers)
- `README.md` (Modified, updated 6 categories, removed outdated Jikan and guest fallback notes)
- `src/components/AddMediaModal.tsx` (Modified, Manga & Novels options, chapter progress fields, type normalization)
- `src/components/WatchProviderBadge.tsx` (Modified, storefront links for manga, novel, and book)
- `src/app/library/page.tsx` (Modified, Manga & Novels category tabs, book alias count & filter handling)
- `src/app/search/page.tsx` (Modified, Manga & Novels pills, game modal bugfix, immediate query dispatch)
- `src/app/media/[id]/page.tsx` (Modified, category-aware header labels and metadata)
- `tests/unit/kitsu-provider.test.ts` (Created, 9 unit tests for anime/manga)
- `tests/unit/openlibrary-provider.test.ts` (Created, 5 unit tests for book search & rating mapping)
- `tests/unit/unified-search-categories.test.ts` (Created, 17 unit tests for category dispatch, fallback, resilience)
- `tests/unit/tmdb-anime-classification.test.ts` (Created, 8 unit tests for anime classification and output purity)
- `tests/unit/ui-category-controls.test.ts` (Created, 11 unit tests for UI contracts across modals, search, library)
- `tests/security/validation.test.ts` (Modified, 8 additional tests for category validation & progress bounds)
- `test-results/milestone-3-implementation-report.md` (Created, comprehensive implementation & verification report)

**Acceptance criteria**
- [x] An audit report is approved prior to feature implementation (`test-results/milestone-3-six-category-audit.md`).
- [x] Users can add, search, edit, browse and track all six categories consistently.
- [x] Unsupported external metadata is handled gracefully without crashing search or UI.
- [x] 100% of test suites pass in reported local verification (19 test files, 201 tests passing).
- [x] TypeScript compiler (`npx tsc --noEmit`) passes in reported local verification with zero errors.
- [x] ESLint (`npm run lint`) passes in reported local verification with zero errors.
- [x] Production build (`npm run build`) succeeds in reported local verification.
- [x] Technical verification and independent CI verification completed (`test-results/milestone-3-final-acceptance-report.md`, CI run 44593093753).
- [x] Formally accepted and approved by user on November 20, 2026.

### Milestone 4 — External source manager & link launcher [COMPLETE & APPROVED]
**Status:** Complete & Formally Approved by Project Owner  
**Implementation Report:** [`test-results/milestone-4-implementation-report.md`](file:///test-results/milestone-4-implementation-report.md)  
**Readiness & Plan:** [`test-results/milestone-4-readiness-and-plan.md`](file:///test-results/milestone-4-readiness-and-plan.md)  
**Final Acceptance Report:** [`test-results/milestone-4-final-acceptance-report.md`](file:///test-results/milestone-4-final-acceptance-report.md)  
**CI verification:** GitHub Actions Run [44696686169](https://github.com/AryanTechie-007/MLocker/actions/runs/44696686169) (commit `3f89d1ae63e4a9b3a558cdd5e0c3b6a7c2c09109`, Ubuntu Linux + Windows packaged Electron clean-install and verified graceful shutdown with exit code 0).

**Tasks**
- [x] Add `MediaSource` and migration (`20261120000000_media_source`).
- [x] Add source CRUD APIs with ownership validation (`/api/media/[id]/sources`, `/api/sources/[id]`).
- [x] Build source registration and management UI on media detail pages (`ExternalSourceManager.tsx`).
- [x] Implement safe URL validation and domain normalization (`source-domain.ts`, `validation.ts`).
- [x] Add external launch action in Electron and web (`launch-url.ts`).
- [x] Add source deletion/update behaviour and associated cascade handling.

**Acceptance criteria**
- [x] A media item can have multiple user-defined sources.
- [x] Only the owner can manage or launch their registered sources.
- [x] Invalid protocols and malformed URLs are rejected.
- [x] Electron opens approved URLs in the system browser.
- [x] Web opens the source in a new tab with safe link attributes (`noopener,noreferrer`).
- [x] Formally accepted and approved by project owner on November 20, 2026.

### Milestone 5 — Session engine and manual tracking foundation [COMPLETE & VERIFIED]
**Status:** Complete & Independently Verified  
**Audit Document:** [`docs/engineering/milestone-5-design-audit.md`](file:///docs/engineering/milestone-5-design-audit.md)  
**Verification:** 405/405 automated tests passing across 30 test suites (295 baseline + 110 new tests, 0 regressions), `npx tsc --noEmit` clean (0 errors), `npm run lint` clean (0 errors), Next.js production build (`npm run build`) passing, and independent victory audit confirmed.

**Tasks**
- [x] Add `ActivitySession` and `ActivityEvent` models with 3-column composite FKs (`prisma/schema.prisma`, `prisma/migrations/20261121000000_session_engine/migration.sql`).
- [x] Implement a platform-independent pure domain session engine (`src/lib/domain/session-engine.ts`) with zero framework imports.
- [x] Implement idempotent event ingestion with atomic CAS updates, sequence gap rejection (`409 SEQUENCE_GAP`), and client FIFO queue.
- [x] Add pause/resume/close/recovery behaviour with dual-bounded active time crediting ($\min(d_{client}, \lfloor\Delta_{server}\rfloor, 17\text{s})$).
- [x] Add session history timeline view on media detail pages (`SessionHistory.tsx`, `media/[id]/page.tsx`).
- [x] Add manual session logging/editing/deletion modal with form state reset on item change (`ManualSessionModal.tsx`).
- [x] Add in-app focus tracking controller (`ActiveSessionTracker.tsx`) with non-intrusive progress prompts.
- [x] Add desktop startup crash recovery sweep (`closeReason: 'crash_recovery'`) and shutdown flush in `electron/database/lifecycle.js` and `electron/shutdown.js`.
- [x] Add desktop SQLite migration runner v3 registration in `electron/database/migrations.js` with dynamic SHA-256 checksum and fallback DDL.
- [x] Add comprehensive test coverage: pure domain FSM (23 tests), validation (31 tests), migration v3 (5 tests), lifecycle recovery (2 tests), REST APIs (18 tests), IDOR isolation (11 tests), UI components (13 tests), and concurrency matrix TC-C01 through TC-C07 (7 tests).

**Acceptance criteria**
- [x] Sessions can be created and recovered without the browser extension.
- [x] Duplicate events do not double-count time.
- [x] Invalid or out-of-order timestamps cannot create negative durations.
- [x] All session records are scoped to the correct user (401 unauth, 404 cross-tenant).
- [x] Concurrency scenarios TC-C01 through TC-C07 pass verification.
- [x] 100% test suite passing (405/405 tests) with zero regressions.
- [x] Packaged desktop runtime database checks in CI verify schema version 3.

### Milestone 6 — Browser extension MVP [COMPLETE — v1.0.4]
**Tasks**
- Create a separate extension package/workspace if appropriate.
- Start with Chromium support.
- Implement pairing and revocable scoped credentials.
- Match only registered source domains/URL patterns.
- Detect tab activation, focus and idle transitions within browser permission limits.
- Send heartbeats and activity events.
- Integrate with the desktop companion and/or authenticated cloud API.
- Add tracking indicator and pause/disable controls.
- Document supported browser versions and known limitations.

**Acceptance criteria**
- Only registered sources are tracked.
- Unrelated browsing activity is not collected.
- A source session pauses on tab deactivation/idle and resumes according to documented rules.
- Extension reconnects do not create duplicate sessions.
- Revoking a device/extension stops its access.

**Implementation notes (v1.0.4)**
- Package: `extension/` (Manifest V3, Chromium 120+), zipped by `npm run extension:pack`. Loaded unpacked; not on a web store.
- Pairing: one-time 8-character code (10 minutes) exchanged at `POST /api/devices/pair` for an `mlk_` token; only its SHA-256 hash is stored. Tokens are scoped by kind (`extension` / `sync`), revocable from Settings, and accepted by the proxy only on an allowlist of routes.
- Matching: the extension requests host access per saved site (`optional_host_permissions`), has no content scripts, and only sends start/heartbeat/pause/stop for registered sources. Catalogue sites, shops and dropped titles are never tracked.
- Reconnects resume the open extension session for the same title and source instead of starting a duplicate.
- Tests: `tests/unit/extension-companion.test.ts`, `tests/api/extension-devices.test.ts`, `tests/api/extension-background.test.ts` (runs the service worker against the real route handlers).

### Milestone 7 — Cloud sync [REMOVED IN v1.0.5 — LOCAL-ONLY]
Cloud sync configuration, server sync APIs (`/api/sync/*`), sync device pairing, and the SQLite change journal triggers/tables (`SyncChange`, `SyncState`, `SyncConnection`) were removed in v1.0.5 (`20261207010000_local_only`, schema v6) per project owner direction so all user library and session data stays strictly local on the user's system. Use **Settings → Your data** (`.zip` export/import) for manual backups or transfers.

### Milestone 8 — Analytics and quality
**Tasks**
- Add daily/weekly/monthly tracked-time aggregates.
- Add a consumption calendar/heatmap.
- Add per-media session history and total tracked time.
- Add progress history.
- Add export/import and backup/restore.
- Move expensive statistics to database aggregation.
- Add performance, accessibility and end-to-end tests.

**Acceptance criteria**
- Analytics derive from valid sessions and explain what tracked time means.
- User can export and restore their data.
- Large libraries do not require loading every record into the client to calculate simple totals.
- Core web and desktop flows pass regression tests.

### Milestone 9 — Advanced integrations (deferred)
Potential future work:
- Content-level episode/chapter progress integrations where technically and contractually supported.
- Game process/platform integrations.
- Firefox and other browser support.
- More sophisticated recommendations.
- Additional device clients.

Do not block the MVP on these integrations.

---

## 8. Testing strategy

### Automated tests
- Unit tests for URL normalisation, source matching, session calculations, heartbeat handling, sync conflict rules and validation.
- API integration tests for authentication, ownership and cross-user access.
- Database migration tests from an empty database and a previous schema.
- Sync tests for retries, duplicate events, offline edits, tombstones and conflicts.
- Electron tests for IPC permissions, external URL handling and clean database setup.
- Extension tests for permissions, tab lifecycle and source matching.

### Manual release checklist
- Fresh web account registration and login.
- Fresh desktop install on a clean machine.
- Offline desktop use followed by successful sync.
- Same account on web and desktop.
- Two accounts with strict data isolation.
- Multiple sources on one media item.
- Source launch on web and desktop.
- Tracking pauses when the relevant tab is inactive or user is idle.
- Browser/desktop crash does not leave sessions counting indefinitely.
- Extension permission revocation stops tracking.
- Export and restore work.
- No credentials or private browsing data appear in logs.

### CI expectations
At minimum, run:
- Lint
- Typecheck
- Unit tests
- API/integration tests
- Production web build
- Electron packaging smoke test where CI supports it

Do not mark a task complete solely because code was written. Link it to a passing test, a reproducible manual check, or a clearly documented external dependency.

---

## 9. Suggested repository organisation

Adapt this to the current structure rather than forcing a large reorganisation.

```text
src/
  app/
  components/
  lib/
    auth/
    db/
    media/
    sources/
    sessions/
    sync/
    validation/
    tracking/
electron/
  main.js
  preload.js
  tracking/
extension/
  manifest.json
  src/
    background/
    content/
    pairing/
    tracking/
prisma/
  schema.prisma
  migrations/
```

Keep domain logic (source validation, session rules, sync merge rules) outside React components and Electron UI code so it can be tested independently.

---

## 10. Developer working agreement

1. Start by inspecting the current branch; do not assume this plan describes the exact current state.
2. Before implementation, report the relevant existing files, current behaviour, and any discrepancy with this plan.
3. Work milestone-by-milestone and use focused pull requests.
4. Do not perform broad rewrites or introduce microservices without a documented need.
5. Do not commit secrets, real user data, database files, build artefacts, or private browsing data.
6. Include migrations and tests with schema/API changes.
7. Preserve existing functionality unless a change is intentional and documented.
8. Update this plan's checkboxes and implementation notes as work is merged.
9. Report blockers and trade-offs explicitly.
10. Never claim automatic watch/read verification when only active-tab/session signals are available.

---

## 11. Progress tracker

| Milestone | Status | Evidence / Reference |
|---|---|---|
| **0. Repository baseline** | Complete | Baseline audit documented; Vitest test runner and GitHub Actions CI configured ([`870543a`](https://github.com/AryanTechie-007/MLocker/commit/870543a562ce87c0ae93a09232b4d400a01b5581)) |
| **1. Security and stability** | Complete | Auth enforcement, relational IDOR remediation, Zod validation, credential cleanup ([`2b933d5`](https://github.com/AryanTechie-007/MLocker/commit/2b933d5c089913ce7a139372f3d4329fdb1df986), CI run [44519584927](https://github.com/AryanTechie-007/MLocker/actions/runs/44519584927), [`test-results/milestone-1-security-report.md`](file:///test-results/milestone-1-security-report.md)) |
| **1.1. Residual security fixes** | Complete | Tenant-safe reads, Electron IPC test suite, modal reset test suite, rotation advisory ([`5e14af1`](https://github.com/AryanTechie-007/MLocker/commit/5e14af180d710e1b285657be0644c1cd331a82ca), [`test-results/credential-rotation-advisory.md`](file:///test-results/credential-rotation-advisory.md)) |
| **1.2. Electron navigation security** | Complete | In-window origin allowlist, child window denial, safe external HTTP/HTTPS delegation ([`c208385`](https://github.com/AryanTechie-007/MLocker/commit/c208385ec85e5757217b2afe1e89fbebb693563f), [`test-results/milestone-1.2-electron-navigation-report.md`](file:///test-results/milestone-1.2-electron-navigation-report.md)) |
| **1.2.1. Protocol allowlist correction** | Complete | Protocol allowlist enforced before origin check in `handleWillNavigate()` ([`856538c`](https://github.com/AryanTechie-007/MLocker/commit/856538c42f6a46039ae0db6edf8c7b72b2f4d0fe), CI run [44525905345](https://github.com/AryanTechie-007/MLocker/actions/runs/44525905345)) |
| **2. Database and desktop reliability** | Complete | Embedded SQLite migration runner, WAL journal mode, pre-migration backups, persistent userData path ([`1b1481f`](https://github.com/AryanTechie-007/MLocker/commit/1b1481fa512ddb506dbbba07bca0bc4225602496), [`8c12fe4`](https://github.com/AryanTechie-007/MLocker/commit/8c12fe489a4d64b86fa207a28dab326883700286), CI run [44532724671](https://github.com/AryanTechie-007/MLocker/actions/runs/44532724671), [`test-results/milestone-2-database-report.md`](file:///test-results/milestone-2-database-report.md)) |
| **2.1. Database lifecycle corrective audit** | Complete | Single migration source of truth, strict structural legacy validation, semantic default equivalence, isolated test DB, graceful Windows Electron shutdown ([`fc8f6b3`](https://github.com/AryanTechie-007/MLocker/commit/fc8f6b376c1f6a9404aae30d42ea6011b9ff0aac), [`30033d2`](https://github.com/AryanTechie-007/MLocker/commit/30033d295f58e7fee93d66b8631360d50f9e9411), [`74a60de`](https://github.com/AryanTechie-007/MLocker/commit/74a60decde3f813cbfbfb1e02dcb1744be216f99), CI run [44569027391](https://github.com/AryanTechie-007/MLocker/actions/runs/44569027391), [`test-results/milestone-2.1-corrective-report.md`](file:///test-results/milestone-2.1-corrective-report.md)) |
| **3. Six media categories** | Complete & Formally Approved | Kitsu provider (anime/manga), Open Library provider (novels/books), canonical `novel` identifier & `book` alias, resilient anime fallback, UI controls, 19 suites & 201 tests passing ([`3c88662`](https://github.com/AryanTechie-007/MLocker/commit/3c886626e42d871d58089071d88c75d48caa3a03), [`4765c1d`](https://github.com/AryanTechie-007/MLocker/commit/4765c1d19fd1cdfa7b1d4650a1b52d09a87a4c05), [`20967d6`](https://github.com/AryanTechie-007/MLocker/commit/20967d63f5767c212077e5e4b46d159c9a3ce752), CI run [44593093753](https://github.com/AryanTechie-007/MLocker/actions/runs/44593093753), [`test-results/milestone-3-final-acceptance-report.md`](file:///test-results/milestone-3-final-acceptance-report.md)) |
| **4. External source manager** | Complete & Formally Approved | `MediaSource` schema v2, domain normalisation, safe external link launcher, 22 suites & 295 tests passing ([`3f89d1a`](https://github.com/AryanTechie-007/MLocker/commit/3f89d1ae63e4a9b3a558cdd5e0c3b6a7c2c09109), CI run [44696686169](https://github.com/AryanTechie-007/MLocker/actions/runs/44696686169), [`test-results/milestone-4-final-acceptance-report.md`](file:///test-results/milestone-4-final-acceptance-report.md)) |
| **5. Session engine** | Complete & Verified | Schema v3, pure domain FSM engine, dual-bounded time accounting, atomic CAS updates, startup crash recovery sweep, REST APIs, timeline UI, 30 suites & 405 tests passing, independent victory audit confirmed |
| **6. Browser extension MVP** | Complete (v1.2.0) | Chromium MV3 companion, scoped revocable extension tokens, `activeTab` 1-click link, cross-chapter & tab-title matching, offline session queue (`POST /api/sessions/offline`), matched-site popup UX |
| **7. Local-only 1+2 mobile sync & Android app** | Complete (v1.2.0) | Schema v7 (`20261213000000_mobile_sync`), SPKI-pinned LAN TLS + mDNS gateway, `.mlsync` AES-256-GCM folder sync, native Kotlin/Compose Android app (`android/`), desktop system tray background mode |
| **8. Analytics and quality** | Complete (v1.3.0) | Tracked-time calendar, weekly totals, streaks, export/import, Wrapped, Taste Profile, Backlog Intelligence, Franchises, Timeline, Calendar/ICS, Journal, Smart Collections, Command Palette, Universal Imports, 100–10k domain perf benchmarks |
| **9. Local Ecosystem & v2.0.0** | Complete (v2.0.0) | Theme-reactive Bookmark M logo, Android GitHub Releases self-updater, Firefox MV3 extension, continuous tab tracking for movies/shows, `ProgressLog` (SQLite v10), DnD collections + PNG/MD/HTML exports, recap cards, scheduled local backups, Quick-Log hotkey (`Ctrl+Shift+M`), batch tags, duplicate merge dry-run, 10 Taste Archetypes, Books without chapters, redesigned Timeline, CI E2E + Android jobs |
| **9.1. Direct Resume Launch (v2.1.0)** | Complete (v2.1.0) | Spotlight Hero **Resume** button directly opens the title's primary registered browser link on Desktop/Web (`SpotlightHero` + `GET /api/media?includeSources=true`) and Android (`MobileSpotlightHero`), with pure-domain `pickPrimaryLaunchSource` parity and deterministic source ordering |
| **M6.1. Stabilization & Migration Readiness (v3.10.0)** | Complete (v3.10.0) | Android Room `exportSchema = true` + KSP schema export + `ALL_MIGRATIONS` registry, Desktop v1→v10 upgrade test (`migrations-v10.test.ts`), `next`/`fflate` advisory fixes, `GET /api/media` pagination + Library paging, relevance-scored Ollama assistant context, updated `docs/privacy.html` & `AGENTS.md` |

---

## 12. Final Product Roadmap (v3.10.0 → v5.0)

> [!IMPORTANT]
> **Non-Negotiable Customization Invariant:** Even during v4.0+ UI and navigation overhauls, **every user customization option must remain available and intact** across Desktop/Web and Android — all 5 built-in palettes, saved custom themes (create/edit/delete), local background media (images, animated GIFs, MP4/WebM videos up to 150 MB), 16 tint swatches + custom tint hex, Frost/Tint/Saturation/Surface wash sliders, Full Glassmorphism Mode, and Readable Text Color presets/custom hex.

### Release Cycle Overview
| Release | Theme | Scope & Exit Condition |
|---|---|---|
| **v3.10.0** | **Stabilization (M6.1)** | Room migrations/schema export, Desktop v1→v10 upgrade safety, security dependency patches, pagination, assistant context relevance, updated privacy docs & `AGENTS.md`. *Exit: existing installs upgrade with zero data loss.* |
| **v4.0.0** | **Media Intelligence** | **Title–Unit–Event** architecture (`MediaUnit` + `MediaEvent`, keeping cached counters on `UserMedia` and avoiding collision with existing `ActivityEvent` pulse audit table), seasons/episodes/chapters/volumes/milestones, rewatches/rereads/replays, per-unit ratings & dates, stable internal IDs + multi-provider references, event-based sync, redesigned detail pages, timeline/stats/Up Next, 6-section navigation consolidation. *Exit: every activity is recorded, retrieved, and synced without losing history.* |
| **v4.1.0** | **The Decision Engine** | Unified *What Next?* page, personalized recommendations with user feedback (*not interested*, *watched elsewhere*, *shorter*, *not in mood*, *more like this*), mood/time filters, release calendar & alerts, smart backlog prioritization, explanations, action-first dashboard, improved onboarding. |
| **v4.2.0** | **Import Preview & Conflict Resolution UI** | Interactive dry-run preview table with **Now vs. File** conflict diffs, bulk & per-row `Skip` / `Merge` / `Overwrite` actions, checkable new-title selection, shared TS/Kotlin conflict-resolution domain (`import-conflicts-v42.json`), and Android ZIP preview parity. |
| **v4.3.0** | **Connected Importers (Trakt, AniList, Steam & StoryGraph)** | Upgraded parsers (covers, sanitized descriptions, dates, repeat tags, Trakt object exports + dedupe, Steam `appid`/hours, StoryGraph `currently-reading`/reread, canonical links), pure Kotlin `ExternalImporters.kt` parity feeding Android's conflict preview dialog, and guided local-first importer cards. |
| **v4.4.0** | **Browser Extension Quick-Add** | One-click Quick-Add from the active browser tab (Chromium & Firefox MV3) via privacy-safe `tab.title`/`tab.url` heuristics and scoped `POST /api/extension/quick-add` with best-effort metadata enrichment, deduplication, and opt-in host permission. |
| **v4.5.0** | **Expanded Android Share-to-MLocker** | Share-to-MLocker Quick-Add New (title/category/status chips + dedupe + link), searchable Link Existing, `+1` progress increment on matched sources, `EXTRA_SUBJECT` title cleanup, and honest completed/dropped handling. |
| **v4.6.0** | **Duplicate Detection, Merging & Cross-Provider Matching** | Union-Find cross-provider matching (`MediaProviderRef` + normalized title, `duplicates-v46.json` TS/Kotlin), history-safe merge migrating units/events/refs/repeatCount, updated `DuplicateMergePanel`, and Android Duplicate Manager card. |
| **v4.7.0** | **Metadata Refresh Manager** | Selective `missing_only` / `overwrite_selected` refresh (`posterUrl`, `year`, `genres`, `overview`) via `metadata-refresh.ts` / `MetadataRefresh.kt` (`metadata-refresh-v47.json`), upgraded `/api/media/enrich`, Settings panel with progress & stop, and Android parity. |
| **v4.8.0** | **Notification & Release Alerts Polish** | Quiet Hours suppression (overnight & same-day), snooze (`1d`/`3d`/`7d`), dismiss, and urgency buckets (`overdue`/`today`/`soon`/`upcoming`) verified via `release-alerts-v48.json` across Desktop/Web (`ReminderSettings`, `ReleaseReminders`, `/discover`) and Android (`TrackingPrefsStore`, `ExploreScreen`). |
| **v4.9.0** | **Onboarding & Sync Protocol v2 (Live Event Sync)** | Backwards-compatible `historyBundle` (`MediaProviderRef`, `MediaUnit`, `MediaEvent`) over LAN TLS sync (`?protocol=2`), verified via `sync-v2-v49.json` with LWW + monotonic tombstones + 2-pass unit parent mapping + IDOR checks, plus polished Desktop/Android onboarding cards. |
| **v5.0.0** | **AI Media Librarian** | History-grounded multi-turn Librarian (`librarian.ts` / `LibrarianEngine.kt`, `librarian-v50.json`), enriched `/api/assistant` context (`MediaUnit`/`MediaEvent`/`repeatCount`/notes) strictly gated behind loopback Ollama `127.0.0.1`, Desktop multi-turn thread, and Android zero-network Local Librarian card. |
| **v5.1.0** | **Natural-Language Library Search** | Pure-domain NL query parser (`nl-search.ts` / `NlSearchParser.kt`, `nl-search-v51.json`) producing inspectable, toggleable filter chips on Desktop `/library` and Android `LibraryScreen`. |
| **v5.2.0** | **Advanced Personal Analytics & Annual Recap** | Completion velocity, active hours, unit completions, rewatch counts, rating drift, peak month, `GET /api/stats/recap?year=YYYY` (`annual-recap-v52.json`), Markdown/JSON export on `/stats`, and Android `AnnualRecapCard` share intent. |
| **v5.3.0** | **Franchise Intelligence & Relationship Mapping** | Prequel/sequel/spin-off/adaptation relationship maps (`franchise-engine.ts` / `FranchiseEngine.kt`, `franchise-v53.json`), tenant-isolated `/api/franchises` APIs reusing existing Prisma tables, Desktop `FranchisesPanel`, and Android `CollectionsScreen` Franchises tab. |
| **v5.4.0** | **Advanced Smart Collections** | AND/OR rule groups (`logicMode`, `minRepeatCount`, `hasProviderRef`, `inactiveDaysMin`, `smart-collections-v54.json`), live match preview builder in Desktop `SmartCollectionsPanel`, and Android `CollectionsScreen` Smart tab. |
| **v5.5.0** | **Shareable Collections, Stats & Friend Comparisons** | Portable `.mlcollection.json` & `.mlstats.json` snapshots + offline Friend Overlap, Shared Backlog & Rating Splits (`shareable-v55.json`) across Desktop `/collections` & `/taste` and Android `CollectionsScreen` & `ExploreScreen`. |
| **v5.6.0** | **One-Click Rate on Platforms** | Safe HTTPS-only direct links (with search fallback) to rate titles on IMDb, Letterboxd, Trakt, TMDB, TVMaze, AniList, MAL, Kitsu, Goodreads, StoryGraph, Open Library, Steam, Backloggd & IGDB (`rate-platforms-v56.json`) beneath the rating control on Desktop `/media/[id]` and Android `DetailScreen`. |
| **v5.7.0** | **Standalone Android Mode** | First-run Android setup choice (**Standalone Phone App** with local profile & optional salted PBKDF2 PIN lock, or **Desktop Companion**), Settings mode switcher/profile editor, and upgrade-safe `mediaLoaded` gating (no laptop required; Desktop/Web bumped in lockstep). |
| **v5.8.0** | **Linux & macOS Desktop Builds** | Native Linux `x64` (`.AppImage`, `.deb`, `latest-linux.yml` with `xvfb-run` runtime check) and unsigned macOS `arm64` + `x64` (`.dmg`, `.zip`, `latest-mac.yml` built natively on `macos-latest` and `macos-15-intel`). |
| **v5.8.1** | **Ecosystem Settings Save Changes** | Unified draft state, Enter-key submit, explicit **Save Changes** button, and dirty-guarded **Test Connection** in `EcosystemSettingsPanel`. |
| **v5.9.0** | **Local Ollama Reliability & Timeout Handling** | Raised `/api/assistant` generation timeout (`8s` → `90s`) and health check (`2.5s` → `4s`) for CPU-bound local models (verified with `qwen2.5:1.5b` warm 80-item benchmark at ~24.8s), plus explicit `504 OLLAMA_TIMEOUT` and HTTP status error reporting. |
| **v5.9.1** | **Grounded Local AI Assistant Facts & Recency** | Added pure `assistant-grounding.ts` with real activity/event/session timestamps, intent-scoped Library Facts (explicit `NONE` for zero rewatches, `#1 MOST RECENT` ordering), `system` + `temperature: 0.1`, grounded Referenced Titles, and `Asking…` UI feedback. |
| **v5.10.0** | **Personal Knowledge Graph & GraphRAG** | Pure TS/Kotlin knowledge graph (`library-graph.ts` / `LibraryGraphEngine.kt`, `library-graph-v510.json`), full-table `loadUserLibraryGraph` GraphRAG for Ollama, tenant-isolated `GET /api/graph`, interactive force-directed `/graph` page, and Android Compose `LibraryGraphCard`. |
| **v6.0.0** | **Balanced Settings Layout** | Balanced two-column Settings layout moving **Duplicate Merge** to the left column opposite **Metadata Refresh Manager**, with **Diagnostics** spanning full horizontal width as the bottom tile. |
| **v6.0.1** | **Library Graph Constellation Redesign & Poster Nodes** | Fixed wall-clamping layout via connected-component constellation + collision-free grid, added constant opaque black (`#050608`) canvas with subtle dot grid, offline-cached rounded **title poster cards** inside graph nodes + Node Inspector, dark-backed pill labels, hover previews, and Android black-canvas graph parity. |
| **v6.0.2** | **Library Graph Hub Budgeting & Widescreen Framing** | Reserved hub budget slots in `filterLibraryGraph` and Android `LibraryGraphCard` so 60+ title libraries never drop genres/edges, plus elliptical widescreen constellation framing and tighter label truncation on dense graphs. |
| **v6.1.0** | **Library Graph Full Screen, Spacious Layout & Smooth Pan/Zoom** | Added Full Screen mode on Desktop/Web (`F` / `Esc` / floating HUD / collapsible inspector) and Android (`Dialog`), dynamic `computeGraphWorldSize` + `Float64Array` community-seeded constellation layout (`Cozy` / `Airy` / `Vast`) with box-aware non-overlap spacing, and 60fps GPU-composited pan/zoom with batched SVG edges and zoom-adaptive labels. |
| **v6.2.0** | **Living Library Graph, Full Node View & Larger Posters** | Removed default node caps on Desktop/Web (`All nodes` + `Tags` on) and Android, scaled posters up to **`92×130` px** with larger world spacing and Android halo nodes, and added 60fps continuous orbital drift, mouse-wake ripple, elastic node dragging with edge tethers, and a `Live`/`Paused` toggle (`Space`). |
| **v6.3.0** *(current)* | **Library-Sized 180×270 Graph Poster Nodes & All Titles Visible** | Scaled media nodes to exact desktop Library poster dimensions (**`180×270` px**, 2:3), defaulted initial view & Reset to `100%` scale with **`Labels: All`** and eager poster loading, expanded world sizing to `285,000 px²/node` with a `1×1` overflow-visible SVG edge layer, and scaled Android nodes/world in parity. |
| **v5.0.0** | **Personal Media OS** | AI media librarian, natural-language library search, advanced analytics & annual recap, franchise intelligence, relationship mapping, advanced smart collections, Linux & macOS support, optional friend comparisons & shareable collections/stats. |

### v4.0 Implementation Milestones (`M6.1–M6.10`)
- **M6.1** *(Done — stable `v3.10.0`)*: Database migrations and stabilization.
- **M6.2** *(Done — pre-release `v4.0.0-alpha.1`)*: Shared media model (`MediaUnit` / `MediaEvent` + multi-provider IDs) and cross-platform TS/Kotlin test fixtures (`shared/fixtures/media-history-v4.json`).
- **M6.3** *(Done — `v4.0.0`)*: Prisma v11 + Room v2 (`MIGRATION_1_2` with committed `1.json`) and unit-level tracking APIs/repositories.
- **M6.4** *(Done — `v4.0.0`)*: Activity events, per-unit ratings, and repeat history (rewatches/rereads/replays).
- **M6.5** *(Done — `v4.0.0`)*: Idempotent legacy migration (`ProgressLog`, `RatingHistory`, primary external IDs) and `migrations-v11.test.ts`.
- **M6.6** *(Done — `v4.0.0`)*: Portable `history.json` export/import compatibility (preserving v3.x backups & `SyncProtocol v1` peers).
- **M6.7** *(Done — `v4.0.0`)*: Media detail unit/event/provider panels on Desktop/Web & Android (full themes/glassmorphism preserved).
- **M6.8** *(Done — `v4.0.0`)*: Consolidated 6-section navigation (`Dashboard`, `Library`, `What Next?`, `Collections`, `Activity`, `Insights`) + Android `Insights` tab & `×N` repeat badges.
- **M6.9** *(Done — `v4.0.0`)*: Full verification, regression, tenant-isolation, and upgrade testing across TS, Kotlin, Playwright, and Windows Electron runtime.
- **M6.10** *(Done — stable `v4.0.0`)*: Release candidate validated and published as stable **v4.0.0** (Desktop SQLite v11, Android Room v2). Next cycle: **v4.1.0 — The Decision Engine**.

> **Sequential Shipping Strategy:** M6.2–M6.9 publish as GitHub **pre-releases** (`prerelease: true`, e.g. `v4.0.0-alpha.1`, `alpha.2`, …). Both Desktop (`electron-updater`) and Android (`AndroidUpdateChecker` via `/releases/latest`) ignore pre-releases, so public users stay safely on **v3.10.0** (and `docs/index.html` stays pinned to `v3.10.0`) until **M6.10** ships stable **`v4.0.0`**.

### Explicitly Deferred (Do NOT Build Yet)
Mandatory cloud backend, full social media platform, content streaming/hosting, full cosmetic rewrite detached from the data model, custom AI model training, subscriptions, plugin marketplace, new OS platforms before existing ones stabilize.

**Current position (v6.3.0):** Shipped **Library-Sized 180×270 Graph Poster Nodes & All Titles Visible** (exact Library poster dimensions, `100%` opening scale, `Labels: All` default, eager posters, `285,000 px²/node` spacing, and Android parity) on top of **v6.2.0**. Schema remains Desktop SQLite **v11** & Android Room **v2**.
