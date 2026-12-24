import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import type { DatabaseSync as SqliteDb } from "node:sqlite";
import path from "node:path";
import os from "node:os";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require("node:sqlite");

import {
  MIGRATIONS,
  LATEST_SCHEMA_VERSION,
  MOBILE_SYNC_MIGRATION_SQL,
  MOBILE_SYNC_MIGRATION_CHECKSUM,
  getMigrationChecksum,
} from "../../electron/database/migrations";
import { runMigrations, getSchemaVersion } from "../../electron/database/migrator";

type Db = SqliteDb;

describe("Schema version 7: local-only mobile sync", () => {
  let dir: string;
  let db: Db;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "mlocker-v7-test-"));
    db = new DatabaseSync(path.join(dir, "v7.db"));
    db.exec("PRAGMA foreign_keys = ON;");
  });

  afterEach(() => {
    try {
      db.close();
    } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const journal = () =>
    db
      .prepare(`SELECT "entity", "entityId", "userId", "op", "origin", "changedAt" FROM "SyncChange" ORDER BY "id"`)
      .all() as Record<string, unknown>[];

  it("is registered as version 7 with its authentic SHA-256 checksum", () => {
    expect(LATEST_SCHEMA_VERSION).toBeGreaterThanOrEqual(7);
    const m7 = MIGRATIONS.find((m) => m.version === 7);
    expect(m7?.name).toBe("20261213000000_mobile_sync");
    expect(m7?.checksum).toBe(getMigrationChecksum(MOBILE_SYNC_MIGRATION_SQL));
    expect(MOBILE_SYNC_MIGRATION_CHECKSUM).toBe(m7?.checksum);
  });

  it("upgrades from v6 while preserving existing data and installing triggers + tombstones", () => {
    runMigrations(db, { targetVersion: 6, migrations: MIGRATIONS, logger: () => {} });
    db.exec(`INSERT INTO "User" ("id", "email") VALUES ('u1', 'u1@test.local')`);
    db.exec(`INSERT INTO "UserMedia" ("id", "userId", "mediaType", "title", "status", "updatedAt") VALUES ('m1', 'u1', 'anime', 'Frieren', 'in_progress', 1700000000000)`);

    runMigrations(db, { targetVersion: 7, migrations: MIGRATIONS, logger: () => {} });
    expect(getSchemaVersion(db)).toBe(7);
    expect((db.prepare(`SELECT "title" FROM "UserMedia" WHERE "id" = 'm1'`).get() as Record<string, unknown>).title).toBe("Frieren");

    db.exec(`UPDATE "UserMedia" SET "watchedEpisodes" = 5 WHERE "id" = 'm1'`);
    expect(journal()).toHaveLength(1);
    expect(journal()[0]).toMatchObject({ entity: "UserMedia", entityId: "m1", op: "upsert", origin: null });
  });

  it("handles cascade deletes cleanly without failing SyncTombstone NOT NULL constraints", () => {
    runMigrations(db, { targetVersion: 7, migrations: MIGRATIONS, logger: () => {} });
    db.exec(`INSERT INTO "User" ("id", "email") VALUES ('u1', 'u1@test.local')`);
    db.exec(`INSERT INTO "UserMedia" ("id", "userId", "mediaType", "title", "status", "updatedAt") VALUES ('m1', 'u1', 'anime', 'Dune', 'in_progress', 1700000000000)`);
    db.exec(`INSERT INTO "MediaSource" ("id", "userMediaId", "name", "url", "normalizedDomain", "updatedAt") VALUES ('src1', 'm1', 'Site', 'https://example.com', 'example.com', 1700000000000)`);
    db.exec(`INSERT INTO "Collection" ("id", "userId", "name", "updatedAt") VALUES ('c1', 'u1', 'Favs', 1700000000000)`);
    db.exec(`INSERT INTO "CollectionItem" ("id", "collectionId", "userMediaId") VALUES ('ci1', 'c1', 'm1')`);

    // Deleting UserMedia cascades to MediaSource & CollectionItem under FK=ON
    db.exec(`DELETE FROM "UserMedia" WHERE "id" = 'm1'`);

    const tombstones = db
      .prepare(`SELECT "entity", "entityId" FROM "SyncTombstone" WHERE "userId" = 'u1'`)
      .all() as { entity: string; entityId: string }[];
    expect(tombstones.some((t) => t.entity === "UserMedia" && t.entityId === "m1")).toBe(true);
  });

  it("clears tombstone when the same id is inserted again, and protects ActivityEvent immutability except during rekey", () => {
    runMigrations(db, { targetVersion: 7, migrations: MIGRATIONS, logger: () => {} });
    db.exec(`INSERT INTO "User" ("id", "email") VALUES ('u1', 'u1@test.local')`);
    db.exec(`INSERT INTO "UserMedia" ("id", "userId", "mediaType", "title", "status", "updatedAt") VALUES ('m1', 'u1', 'movie', 'Film', 'completed', 100)`);
    db.exec(`DELETE FROM "UserMedia" WHERE "id" = 'm1'`);
    expect(db.prepare(`SELECT COUNT(*) AS c FROM "SyncTombstone"`).get()).toEqual({ c: 1 });

    db.exec(`INSERT INTO "UserMedia" ("id", "userId", "mediaType", "title", "status", "updatedAt") VALUES ('m1', 'u1', 'movie', 'Film', 'completed', 200)`);
    expect(db.prepare(`SELECT COUNT(*) AS c FROM "SyncTombstone"`).get()).toEqual({ c: 0 });

    db.exec(`INSERT INTO "ActivitySession" ("id", "userId", "userMediaId", "startedAt", "status", "updatedAt") VALUES ('s1', 'u1', 'm1', 1, 'completed', 1)`);
    db.exec(`INSERT INTO "ActivityEvent" ("id", "sessionId", "userId", "userMediaId", "eventType", "sequenceNumber", "clientNonce", "timestamp", "durationSeconds", "isFocused") VALUES ('e1', 's1', 'u1', 'm1', 'START', 1, 'n1', 1, 0, 1)`);
    expect(() => db.exec(`UPDATE "UserMedia" SET "id" = 'm_canon' WHERE "id" = 'm1'`)).toThrow(/immutable/);

    db.exec(`INSERT INTO "SyncState" ("key", "value") VALUES ('rekey', '1')`);
    db.exec(`UPDATE "UserMedia" SET "id" = 'm_canon' WHERE "id" = 'm1'`);
    db.exec(`DELETE FROM "SyncState" WHERE "key" = 'rekey'`);
    expect((db.prepare(`SELECT "userMediaId" FROM "ActivityEvent" WHERE "id" = 'e1'`).get() as Record<string, unknown>).userMediaId).toBe("m_canon");
  });
});
