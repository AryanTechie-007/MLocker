# MLocker — Android Companion App & Local-Only 1+2 Sync Architecture Design

**Status:** Draft Engineering Design Specification (Awaiting Project Owner Review)  
**Target Clients:** Desktop (Electron + Next.js + SQLite today; future Rust Desktop compatible) & Mobile (Native Android: Kotlin + Jetpack Compose + Room SQLite)  
**Sync Model:** Hybrid `1 + 2` Local-Only P2P (Live LAN Sync + Encrypted Syncthing Folder JSON Deltas) with QR Account Pairing  
**Date:** December 13, 2026  

---

## 1. Executive Summary & Architectural Goals

This document defines the architecture, security model, wire/file sync protocol, database updates, and Android implementation blueprint for bringing **MLocker** to Android with automatic cross-device updates **without storing any user data on a central cloud server**.

### Non-Negotiable Constraints (Aligned with `AGENTS.md`)
1. **Zero Central Cloud Server:** No MLocker cloud backend or hosted database stores user library, source, collection, or session data.
2. **No Raw SQLite File Syncing:** Desktop and Android maintain independent SQLite databases. Devices synchronize only validated, schema-checked JSON delta records (`SyncProtocol v1`)—never binary `.db` files.
3. **Strict Account Isolation:** Every `UserMedia`, `MediaSource`, `Collection`, `CollectionItem`, and `ActivitySession` record belongs to one local `User` account (`userId`). QR pairing binds a phone to that exact account.
4. **Electron Security Preserved:** The main Next.js UI server in `electron/main.js` stays bound strictly to `127.0.0.1`. LAN communication runs on a separate, opt-in, SPKI-pinned TLS sync listener exposing only pairing and sync routes.
5. **Language-Agnostic Protocol for Future Rust Desktop:** Every endpoint, TLS pin convention, QR format, conflict rule, and `.mlsync` file format is defined as a clean, framework-free specification. Today's Electron/Node backend and a future Rust Desktop (e.g., Tauri / Axum + `rusqlite`) implement the exact same protocol so the Android app needs zero changes during a future desktop rewrite.

---

## 2. System Topology (`1 + 2` Hybrid Local Sync)

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│                         USER'S LOCAL DEVICES ONLY                            │
│                    (Zero Central MLocker Cloud Server)                       │
├──────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  ┌────────────────────────────────────┐   ┌───────────────────────────────┐  │
│  │     Desktop (Electron + SQLite)    │   │   Android (Kotlin + Compose)  │  │
│  │                                    │   │                               │  │
│  │  • Next.js UI (127.0.0.1 ONLY)     │   │  • Compose UI (5-Tab Shell)   │  │
│  │  • Local SQLite (userData)         │   │  • Room SQLite (App Private)  │  │
│  │  • SyncJournal + Triggers          │   │  • SyncOutbox + Tombstones    │  │
│  │  • Live UI Event Stream (SSE/IPC)  │   │  • CameraX QR + Keystore      │  │
│  └──────┬──────────────────────┬──────┘   └──────┬──────────────────┬─────┘  │
│         │                      │                 │                  │        │
│   Option 1: Live LAN     Option 2: Folder    Option 1: OkHttp   Option 2:    │
│   TLS Sync Server        Delta Driver        SPKI-Pinned TLS    SAF + Worker │
│   (0.0.0.0:47832)        (.mlsync AES-GCM)   + NsdManager mDNS  (.mlsync)    │
│         │                      │                 │                  │        │
│         └──────────┬───────────┼─────────────────┘                  │        │
│                    │           │                                    │        │
│                    ▼           └──────────────────┬─────────────────┘        │
│         Direct Wi-Fi / Tailscale                  ▼                          │
│         (Instant ~100ms–1s Push/Pull)    Syncthing P2P Synced Folder         │
│                                          (Async Offline Delivery)            │
└──────────────────────────────────────────────────────────────────────────────┘
```

### How Option 1 and Option 2 Complement Each Other
| Scenario | Active Path | Behavior |
|---|---|---|
| **Both apps open on same Wi-Fi (or Tailscale)** | **Option 1 (LAN TLS + Push Event)** | Instant (~<1s) bidirectional delta push/pull + live UI auto-refresh on both Desktop and Android. |
| **App opens after offline edits on phone** | **Option 1 → Option 2 fallback** | Android discovers Desktop via mDNS (`_mlocker._tcp`) and flushes queued changes over LAN immediately; if Desktop is unreachable, changes are already written to the Syncthing delta folder. |
| **PC asleep/off or phone on mobile data** | **Option 2 (Syncthing `.mlsync`)** | Android writes an encrypted per-device `.mlsync` delta packet to the chosen Syncthing folder; Syncthing syncs it peer-to-peer whenever a path exists, even if the two devices are never awake at the same time. |
| **Duplicate delivery across both paths** | **Idempotent LWW + Sequence Tracking** | Every change carries `updatedAtMs` + `originDeviceId` + sequence state. Applying an already-seen change via the second transport is a deterministic no-op (`ignored`). |

---

## 3. Language-Agnostic Sync Protocol (`SyncProtocol v1`)

### 3.1 Synced Entities & Topological Order
Reusing and adapting MLocker's proven 5-entity sync scope (parents always applied before children; deletes applied children before parents):

| Order | Entity | Primary Key | Natural/Deduplication Key | Version Timestamp Field |
|---|---|---|---|---|
| `0` | `UserMedia` | `id` (`cuid` / `uuid`) | `(userId, mediaType, externalId)` when `externalId != null` | `updatedAt` |
| `1` | `Collection` | `id` | None (distinct user lists) | `updatedAt` |
| `2` | `MediaSource` | `id` | `(userMediaId, normalizedUrl)` | `updatedAt` |
| `3` | `CollectionItem` | `id` | `(collectionId, userMediaId)` | `createdAt` |
| `4` | `ActivitySession` | `id` | `id` (only sealed sessions: `completed \| recovered \| abandoned`) | `updatedAt` |

Notes:
- **Running Sessions Stay Local:** Sessions in `active` or `paused` state do **not** emit sync changes until sealed (`completed`, `recovered`, or `abandoned`).
- **`mobile` Source Type:** Extend `SESSION_SOURCE_TYPES` in [`src/lib/domain/session-engine.ts`](file:///c:/Users/Aryan/Projects/Media-Locker/src/lib/domain/session-engine.ts) and [`src/lib/domain/data-export.ts`](file:///c:/Users/Aryan/Projects/Media-Locker/src/lib/domain/data-export.ts) to include `"mobile"` alongside `"web"`, `"desktop"`, `"manual"`, `"extension"`.
- **`ActivityEvent` Granularity:** Raw heartbeat pulses remain local to the device that recorded the session (matching MLocker's existing export & prior sync boundary) so sync packets stay compact.

### 3.2 Wire Change Envelope
```json
{
  "format": "mlocker-delta",
  "version": 1,
  "syncNamespaceId": "ns_01J...",
  "originDeviceId": "dev_android_01...",
  "seq": 42,
  "sentAt": "2026-12-13T10:15:30.123Z",
  "changes": [
    {
      "entity": "UserMedia",
      "entityId": "cm4abc123",
      "op": "upsert",
      "versionTs": 1797156930123,
      "originDeviceId": "dev_android_01...",
      "data": { "...": "full validated entity snapshot (no userId)" }
    },
    {
      "entity": "MediaSource",
      "entityId": "cm4src999",
      "op": "delete",
      "versionTs": 1797156935000,
      "originDeviceId": "dev_android_01..."
    }
  ]
}
```

### 3.3 Deterministic Conflict & Deduplication Rules (No Central Server Needed)

1. **Last-Write-Wins (LWW) with Deterministic Tie-Break:**
   - Every change carries `(versionTs: integer epoch ms, originDeviceId: string)`.
   - An incoming change wins over local state `(localVersionTs, localOriginDeviceId)` if and only if:
     - `incoming.versionTs > localVersionTs`, **OR**
     - `incoming.versionTs == localVersionTs && incoming.originDeviceId > localOriginDeviceId` (lexicographical tie-break guarantees every peer converges identically).
   - **Clock Skew Guard:** On LAN sync, Desktop returns `serverTimeMs` in `/sync/status` and `/sync/pull`. If `|desktopMs - mobileMs| > 30_000`, Android logs a non-blocking warning banner (*"Device clocks differ by X seconds; check automatic time"*), and on receive, local HLC/monotonic stamping ensures replies are strictly newer (`max(nowMs, incoming.versionTs + 1)`).

2. **Deletion Tombstones (`SyncTombstone`):**
   - Deletions record `(userId, entity, entityId, deletedAtMs, originDeviceId)` in `SyncTombstone` and emit `op: "delete"`.
   - Any `upsert` whose `(versionTs, originDeviceId)` is older than or equal to the tombstone is ignored—preventing deleted items from resurrecting when an offline peer reconnects.
   - A genuinely newer `upsert` (`versionTs > deletedAtMs`) clears the tombstone and restores/creates the row.
   - Tombstones are retained for **90 days** (or until every non-revoked paired peer has acknowledged past that timestamp).

3. **Offline Catalogue Deduplication Without a Central Server (`IdAlias`):**
   - Suppose Desktop and Android are both offline and independently add the same anime (`mediaType = "anime"`, `externalId = "kitsu:7442"`) under two different IDs (`id_A` created at `T1`, `id_B` created at `T2`).
   - Instead of relying on a central server to pick the winner:
     - **Both peers run the exact same deterministic winner rule:** compare `(createdAtMs, id)`. The **earlier `createdAtMs`** (tie-broken by **lexicographically smaller `id`**) is canonical!
     - If incoming `UserMedia` loses to local `UserMedia` on `(mediaType, externalId)`:
       - Keep local `id`, record `SyncIdAlias(aliasId = incoming.id -> canonicalId = local.id)`, and merge fields using LWW if incoming has newer `updatedAt`.
     - If incoming `UserMedia` wins over local `UserMedia`:
       - Inside one transaction, `rekey` local `UserMedia` from `local.id -> incoming.id` (cascading to `MediaSource`, `CollectionItem`, `ActivitySession`, `ActivityEvent` via `ON UPDATE CASCADE` with controlled `rekey` trigger state), record `SyncIdAlias(aliasId = local.id -> canonicalId = incoming.id)`, and re-queue child rows if needed.
     - Same deterministic `(createdAtMs, id)` tie-break applies to `(collectionId, userMediaId)` on `CollectionItem` and `(userMediaId, url)` on `MediaSource`.
     - Before applying any child change (`MediaSource`, `CollectionItem`, `ActivitySession`), resolve its `userMediaId` / `collectionId` / `sourceId` through `SyncIdAlias` so delayed folder packets referencing a superseded ID still attach to the right canonical parent!

4. **Loop Suppression Across Both Transports (`1 + 2`):**
   - When a peer applies an incoming change from `peerDeviceId`, the database trigger/journal records `origin = peerDeviceId`.
   - **Folder Driver (`Option 2`):** Exports ONLY rows where `origin IS NULL` (changes authored locally on this device). It never re-exports changes learned from another device.
   - **LAN Sync (`Option 1`):** Tracks `lastLanCursor` per peer and skips journal rows where `origin == requestingDeviceId`. Even if a multi-device fan-out or `1 + 2` overlap delivers the same mutation twice, Rule #1 (LWW strict `>` check) guarantees the second delivery is a safe no-op.

---

## 4. QR Code Account Pairing & Security Model

### 4.1 Security Architecture
- **No Plaintext LAN Exposure of Next.js:** `electron/main.js` keeps Next.js bound to `127.0.0.1`.
- **Dedicated Opt-In TLS Sync Server:**
  - Runs inside Electron main process (or dedicated Node worker) **only when LAN Sync is enabled** and either a pairing code is active or at least one paired mobile device exists.
  - Generates a persistent ECDSA P-256 self-signed certificate in `app.getPath('userData')/sync-cert.pem` + `sync-key.pem`.
  - Computes the certificate's **SHA-256 SPKI pin** (`pin-sha256`).
  - Android configures `OkHttpClient` with `CertificatePinner` (plus custom X509 TrustManager validating *strictly* the pinned SPKI hash from the QR code—rejecting everything else, even system CAs, for that endpoint!).
  - **Result:** Full TLS encryption on public/shared Wi-Fi with zero CA warnings and zero MITM exposure.

### 4.2 QR Code Payload (`mlocker://pair/v1`)
Displayed in Desktop **Settings → Mobile Sync** while signed into a specific account:
```text
mlocker://pair/v1?
  addrs=192.168.1.42:47832,100.88.12.5:47832
  &code=ABCD-EF23
  &pin=sha256/47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU
  &acct=aryan%40local
  &desk=Aryan-PC
```
Notice what is **NOT** in the QR code:
- Neither the long-lived `mlk_` bearer token nor the 256-bit `folderKey` appears in the QR payload.
- If someone photographs the screen after pairing, `code` is already invalidated (single-use, 10-minute TTL).

### 4.3 Pairing Handshake Flow
```text
Desktop (Signed in as User A)                  Android App
──────────────────────────────                  ───────────
1. User clicks "Pair Android"
   -> Creates pending Device(kind="mobile",
      userId=UserA, pairingCodeHash, 10m TTL)
   -> Displays QR code
                                                2. User scans QR via CameraX
                                                   -> Validates scheme & SPKI pin
                                                   -> Probes addrs via HTTPS+Pin:
                                                      POST /sync/pair
                                                      { code, deviceName,
                                                        deviceId, platform:"android" }
3. Verifies pairingCodeHash (atomic single-use)
   -> Generates mlk_<random> token (stores SHA-256)
   -> Retrieves/creates User A's syncNamespaceId
      & 256-bit folderKey (AES-GCM encrypted at rest)
   -> Returns over pinned TLS:
      { token, deviceId, syncNamespaceId,
        folderKeyBase64, accountEmail,
        desktopDeviceId, serverTimeMs }
                                                4. Stores token + folderKey + pin
                                                   in Android Keystore
                                                   (EncryptedSharedPreferences)
                                                5. Runs initial full LAN pull
                                                   (GET /sync/pull?cursor=0)
                                                   + pushes any pre-existing local items
```

---

## 5. Option 1: LAN Live Sync API & Instant Refresh

### 5.1 Endpoints on Desktop Sync Listener (`https://<lan-ip>:<port>`)
All endpoints except `/sync/pair` and `/sync/status` require `Authorization: Bearer mlk_<token>` validated via SHA-256 lookup against `Device` where `kind = "mobile"` and `revokedAt IS NULL`.

| Method & Path | Auth | Purpose |
|---|---|---|
| `GET /sync/status` | None / Optional Bearer | Minimal health check (`{ ok: true, protocol: 1, desktopDeviceId, serverTimeMs }`). No user data. |
| `POST /sync/pair` | Single-use `code` | Exchanges QR pairing code for `mlk_` token + `syncNamespaceId` + `folderKey`. Rate-limited. |
| `POST /sync/push` | `Bearer mlk_...` | Receives up to 200 `WireChange` items, validates with Zod, applies LWW + tombstones + `IdAlias`, returns `ApplyResult[]`. |
| `GET /sync/pull?cursor=<n>&limit=500` | `Bearer mlk_...` | Returns ordered changes since `cursor` for that `userId` (excluding `origin == deviceId`), plus `nextCursor`, `more`, `serverTimeMs`. |
| `GET /sync/events` (SSE or WebSocket) | `Bearer mlk_...` | Persistent stream emitting `{ type: "changes_available", cursor, serverTimeMs }` immediately when Desktop commits a mutation. |

### 5.2 Service Discovery (mDNS / DNS-SD)
- Desktop advertises `_mlocker._tcp.local.` on the LAN port with TXT metadata: `v=1`, `ns=<syncNamespaceId>` (non-reversible ID, no email/titles), `did=<desktopDeviceId>`.
- Android uses built-in `android.net.nsd.NsdManager` to dynamically discover Desktop's current LAN IP even when router DHCP changes its IP! (Manual/Tailscale fallback IP list from QR `addrs` + editable host in Android Sync Settings.)

### 5.3 Instant UI Refresh on Desktop
- Whenever Desktop applies incoming changes from Android (via Option 1 `POST /sync/push` or Option 2 folder watch):
  - Electron emits an internal event (`sync:data-updated`) → forwarded safely via `electron/preload.js` (`window.electronAPI.sync.onUpdated`) AND/OR an authenticated loopback SSE endpoint (`/api/sync/stream` on `127.0.0.1`) so open Next.js pages (`Library`, `Dashboard`, `Media Detail`, `Collections`, `Stats`) refresh automatically without user reload.

---

## 6. Option 2: Syncthing / Synced-Folder Encrypted Delta Format

### 6.1 Folder Layout
Inside the user-chosen shared folder (configured via native folder picker on Desktop and `ACTION_OPEN_DOCUMENT_TREE` SAF on Android):
```text
<SyncRoot>/
  <syncNamespaceId>/
    peers/
      <deviceId>/
        000001.mlsync
        000002.mlsync
        ...
```
- **Strict Ownership Rule:** Each device writes **only** inside its own `peers/<ownDeviceId>/` directory using atomic temp-write + rename (`.tmp` → `000001.mlsync`). No device ever modifies another peer's files. This guarantees zero file-lock or Syncthing conflict-copy collisions.

### 6.2 `.mlsync` Encrypted Binary Format (`v1`)
- **Bytes `0..3`:** ASCII magic `MLKS`
- **Byte `4`:** Format version `0x01`
- **Bytes `5..16`:** 12-byte random CSPRNG nonce/IV
- **Bytes `17..N`:** AES-256-GCM ciphertext + 16-byte authentication tag
- **Key:** 256-bit `folderKey` shared over pinned TLS during QR pairing
- **AAD (Additional Authenticated Data):** UTF-8 `"mlocker-sync-v1|<syncNamespaceId>|<originDeviceId>|<seq>"` — prevents file swapping or cross-account replay
- **Plaintext Payload:** Gzip-compressed or UTF-8 JSON `SyncEnvelope` (max 500 changes per packet, max 5 MB compressed).

### 6.3 Compaction & Garbage Collection
- When a single peer's folder reaches >50 `.mlsync` files (or >5 MB), the owning device may optionally emit a `snapshot-<seq>.mlsync` containing the coalesced current state + active tombstones and mark superseded packet sequence numbers in `checkpoint.json` (after a conservative retention window of 30 days so offline peers aren't stranded).

---

## 7. Database Schema Updates (Desktop SQLite v7 & Android Room)

### 7.1 Desktop Prisma / SQLite Migration (`20261213000000_mobile_sync`, Schema v7)
Per [`AGENTS.md`](file:///c:/Users/Aryan/Projects/Media-Locker/AGENTS.md) and [`electron/database/migrations.js`](file:///c:/Users/Aryan/Projects/Media-Locker/electron/database/migrations.js):
1. Extend `Device.kind` to allow `"extension" | "mobile"` and add `lanMeta` (nullable JSON/text for last known device platform/model).
2. Add `UserSyncConfig` (`userId` PK FK → `User`, `syncNamespaceId` unique, `folderKeyCipher`, `syncFolderPath`, `lanSyncEnabled`, `lanSyncPort`, `updatedAt`).
3. Add `SyncChange` (`id` autoincrement PK, `entity`, `entityId`, `userId`, `op`, `origin`, `changedAtMs`).
4. Add `SyncState` (`key` PK, `value`) for transaction-scoped `applying` and `rekey` trigger guards.
5. Add `SyncTombstone` (`userId`, `entity`, `entityId`, `deletedAtMs`, `originDeviceId`, composite PK `[userId, entity, entityId]`).
6. Add `SyncIdAlias` (`userId`, `entity`, `aliasId`, `canonicalId`, `createdAt`, composite PK `[userId, entity, aliasId]`).
7. Add `SyncPeerCursor` (`deviceId` PK FK → `Device`, `lastLanCursor`, `folderAppliedSeqJson`, `lastSyncAt`, `lastError`).
8. Re-create SQLite triggers (`AFTER INSERT / UPDATE / DELETE` on `UserMedia`, `MediaSource`, `Collection`, `CollectionItem`, and sealed `ActivitySession`) plus `SyncState.rekey` exemption on `trg_activityevent_prevent_update`.
9. Register migration v7 + SHA-256 checksum in `electron/database/migrations.js` and update CI schema version assertion.

### 7.2 Android Room Database (`mlocker_android.db`)
- Mirrors the exact same core entities (`user_media`, `media_sources`, `collections`, `collection_items`, `activity_sessions`, `activity_events`) with foreign keys `ON DELETE CASCADE` and `ON UPDATE CASCADE`.
- Plus local sync metadata tables (`sync_accounts`, `sync_outbox`, `sync_tombstones`, `sync_id_aliases`, `sync_peer_cursors`, `sync_config`).
- Every Room repository mutation wraps data write + `sync_outbox` / `sync_tombstones` update inside a single `@Transaction`.

---

## 8. Android App Architecture (`android/`)

### 8.1 Tech Stack & Modules
- **Language / UI:** Kotlin 2.x, Jetpack Compose, Material 3 (custom MLocker theme tokens matching [`src/app/globals.css`](file:///c:/Users/Aryan/Projects/Media-Locker/src/app/globals.css): `#17191B` background, `#141617` nav bar, `#222522` elevated cards, `#C7A96B` brass accent, `#EAE7DF` text, `#6FA682` completed, `#C99A5B` on hold, `#C86D6A` dropped).
- **Persistence:** Room (SQLite WAL mode) + DataStore / `EncryptedSharedPreferences` (Android Keystore).
- **Networking & Sync:** OkHttp 4 (SPKI pinning + SSE/WebSocket), `kotlinx.serialization`, Android `NsdManager`, `WorkManager` (periodic folder/LAN sync + immediate expedition on network restore), SAF `DocumentFile`.
- **QR & Media Launch:** CameraX + ML Kit Barcode Scanner; Chrome Custom Tabs / `Intent.ACTION_VIEW` with strict `http:` / `https:` URL allowlist.
- **Image Caching:** Coil 3 with disk + memory cache so library posters remain visible offline.

### 8.2 Package Structure (`android/app/src/main/java/com/medialocker/app/`)
```text
├── core/
│   ├── domain/          # Category enums, validation bounds, session FSM, LWW/alias rules
│   ├── crypto/          # AES-256-GCM .mlsync reader/writer, Android Keystore wrapper
│   └── network/         # OkHttp SPKI pinner, mDNS NsdManager discovery, public search APIs
├── data/
│   ├── db/              # Room database, entities, DAOs, migrations, transactional outbox
│   ├── search/          # Public zero-key clients: Kitsu, OpenLibrary, Steam, TVMaze, iTunes, Wikipedia
│   ├── backup/          # Portable .zip exporter/importer compatible with mlocker-export v1
│   └── sync/            # SyncCoordinator (Option 1 LAN client + Option 2 SAF Folder driver + WorkManager)
├── ui/
│   ├── theme/           # Warm charcoal & brass Material 3 theme
│   ├── navigation/      # 5-tab bottom bar (Home, Library, Search, Lists, Stats) + Detail/Settings
│   ├── home/            # Up Next, quick +1 ep/ch, active session banner, recommendations
│   ├── library/         # 6-category tabs, status filters, search/sort, bulk actions
│   ├── search/          # Unified 6-category online search + manual entry
│   ├── detail/          # Edit modal/sheet, ExternalSourceManager, SessionTimer & ManualSession
│   ├── collections/     # Lists management & item ordering
│   ├── stats/           # Summary tiles, consumption heatmap, breakdowns
│   └── settings/        # QR pairing scanner, Sync status, Syncthing folder picker, .zip backup
```

### 8.3 Metadata Search on Android (Zero Backend Required)
Matches [`src/lib/api/unified-search.ts`](file:///c:/Users/Aryan/Projects/Media-Locker/src/lib/api/unified-search.ts): all six categories query free public APIs directly from Android with zero API keys:
- **Movies:** Wikipedia Film + iTunes Search
- **TV Shows:** TVMaze + Wikipedia TV
- **Anime / Manga:** Kitsu API v3
- **Games:** Steam Store + Wikipedia Game
- **Books / Novels:** Open Library + Apple Books + Wikipedia Book
- **Manual Entry:** Always available offline for all 6 categories.

---

## 9. Future Rust Desktop Migration Compatibility Contract

When Desktop later transitions from Electron/Next.js to a **Rust Desktop** (e.g., Tauri + Rust / Axum + `rusqlite`), Android stays **100% unchanged** provided the Rust Desktop implements:
1. Same SQLite schema (`UserMedia`, `MediaSource`, `Collection`, `CollectionItem`, `ActivitySession`, `Device`, `SyncChange`, `SyncTombstone`, `SyncIdAlias`).
2. Same TLS SPKI pin generation + QR `mlocker://pair/v1` URI format.
3. Same HTTP/SSE endpoints (`/sync/status`, `/sync/pair`, `/sync/push`, `/sync/pull`, `/sync/events`) with `Bearer mlk_` SHA-256 auth.
4. Same `.mlsync` v1 AES-256-GCM binary framing & `SyncEnvelope` JSON schema.
5. Same deterministic LWW `(versionTs, originDeviceId)` + `(createdAtMs, id)` canonical deduplication rules.

---

## 10. Phased Implementation Plan

### Phase 1 — Desktop Sync Protocol & Pairing Foundation
- Add Prisma migration v7 (`20261213000000_mobile_sync`), update `electron/database/migrations.js`, `schema-validator.js`, and CI version checks.
- Implement pure domain `src/lib/domain/sync.ts` (Zod schemas, LWW, deterministic catalogue deduplication, `.mlsync` envelope validation, `"mobile"` session source type).
- Implement `src/lib/db/sync.ts` + `SyncFolderDriver` (AES-256-GCM `.mlsync` read/write + `chokidar`/`fs.watch` folder watcher).
- Implement `electron/sync-server.js` (self-signed ECDSA cert + SPKI pin, opt-in TLS LAN listener, mDNS advertisement, SSE `/sync/events`, loopback UI refresh event).
- Add Desktop **Settings → Mobile Sync** UI (`QR code`, paired phones list/revoke, Syncthing folder picker, live sync status).
- **Tests:** Domain unit tests, IDOR/auth tests on `/sync/*`, concurrency & dual-transport (`1 + 2`) deduplication tests, `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build`.

### Phase 2 — Android App Core (Offline-First Kotlin + Jetpack Compose)
- Scaffold `android/` Gradle project (Kotlin, Compose, Material 3, Room, Coil, OkHttp, WorkManager, CameraX + ML Kit).
- Build Room schema, DAOs, transactional outbox, and MLocker dark/brass theme.
- Implement core screens: Home, Library (all 6 categories), Search & Add (6 public providers + manual entry), Media Detail + External Source Launcher (`http:`/`https:` validated), Session Timer & Manual Session modal, Collections, Stats, `.zip` Backup Export/Import.

### Phase 3 — Android `1 + 2` Sync & End-to-End Verification
- Implement QR Scanner + SPKI-pinned `POST /sync/pair` + Android Keystore storage.
- Implement Option 1 (`NsdManager` mDNS discovery + OkHttp LAN push/pull + SSE live sync).
- Implement Option 2 (SAF `ACTION_OPEN_DOCUMENT_TREE` folder picker + AES-256-GCM `.mlsync` reader/writer + `WorkManager` background sync).
- Run cross-device integration tests (offline edits on both sides, simultaneous catalogue item additions, deletions/tombstones, LAN live push, Syncthing folder roundtrip, Android `./gradlew test` + `adb` smoke check).

---

## 11. Environment Prerequisites (Windows Workstation)

Before Phase 2/3 Android compilation begins:
- **Already present:** `node`, `npm`, `ANDROID_HOME=C:\Users\Aryan\AppData\Local\Android\Sdk` (`adb`, `platforms`, `build-tools`, `ndk`, `emulator`).
- **Needed for building Android APKs:** JDK 17+ (`JAVA_HOME` / `java` on `PATH`) and Android Studio / Gradle wrapper (Phase 1 Desktop work can start immediately with existing `node`/`npm`).
