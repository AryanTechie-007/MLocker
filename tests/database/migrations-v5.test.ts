import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import type { DatabaseSync as SqliteDb } from "node:sqlite";
import path from "node:path";
import os from "node:os";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require("node:sqlite");

import { MIGRATIONS, LATEST_SCHEMA_VERSION, SYNC_MIGRATION_SQL, SYNC_MIGRATION_CHECKSUM, getMigrationChecksum } from "../../electron/database/migrations";
import { runMigrations, getSchemaVersion } from "../../electron/database/migrator";

type Db = SqliteDb;

describe("Schema version 5: sync journal", () => {
  let dir: string;
  let db: Db;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "mlocker-v5-test-"));
    db = new DatabaseSync(path.join(dir, "v5.db"));
    db.exec("PRAGMA foreign_keys = ON;");
  });
  afterEach(() => {
    try {
      db.close();
    } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const journal = () => db.prepare(`SELECT "entity", "entityId", "userId", "op", "origin", "changedAt" FROM "SyncChange" ORDER BY "id"`).all() as Record<string, unknown>[];

  it("is registered as version 5 with its real checksum", () => {
    expect(LATEST_SCHEMA_VERSION).toBeGreaterThanOrEqual(5);
    const m5 = MIGRATIONS.find((m) => m.version === 5);
    expect(m5?.name).toBe("20261207000000_sync");
    expect(m5?.checksum).toBe(getMigrationChecksum(SYNC_MIGRATION_SQL));
    expect(SYNC_MIGRATION_CHECKSUM).toBe(m5?.checksum);
  });

  it("upgrades a v4 database without touching its data, then journals changes", () => {
    runMigrations(db, { targetVersion: 4, migrations: MIGRATIONS, logger: () => {} });
    db.exec(`INSERT INTO "User" ("id", "email") VALUES ('u1', 'a@test.local')`);
    db.exec(`INSERT INTO "UserMedia" ("id", "userId", "mediaType", "title", "status", "updatedAt") VALUES ('m1', 'u1', 'movie', 'Old', 'completed', 1700000000000)`);

    runMigrations(db, { targetVersion: 5, migrations: MIGRATIONS, logger: () => {} });
    expect(getSchemaVersion(db)).toBe(5);
    expect((db.prepare(`SELECT "title" FROM "UserMedia" WHERE "id" = 'm1'`).get() as Record<string, unknown>).title).toBe("Old");
    // Rows from before the upgrade aren't journaled; sync seeds them when it's set up.
    expect(journal()).toEqual([]);

    db.exec(`UPDATE "UserMedia" SET "title" = 'New' WHERE "id" = 'm1'`);
    db.exec(`INSERT INTO "Collection" ("id", "userId", "name", "updatedAt") VALUES ('c1', 'u1', 'List', 1700000000000)`);
    db.exec(`INSERT INTO "CollectionItem" ("id", "collectionId", "userMediaId", "order") VALUES ('i1', 'c1', 'm1', 0)`);
    const rows = journal();
    expect(rows.map((r) => [r.entity, r.entityId, r.op, r.userId, r.origin])).toEqual([
      ["UserMedia", "m1", "upsert", "u1", null],
      ["Collection", "c1", "upsert", "u1", null],
      ["CollectionItem", "i1", "upsert", "u1", null],
    ]);
  });

  it("records where applied changes came from, and stamps deletes no earlier than the row they removed", () => {
    runMigrations(db, { targetVersion: 5, migrations: MIGRATIONS, logger: () => {} });
    const future = Date.UTC(2099, 0, 1);
    db.exec(`INSERT INTO "User" ("id", "email") VALUES ('u1', 'a@test.local')`);
    db.exec(`INSERT INTO "SyncState" ("key", "value") VALUES ('applying', 'device-9')`);
    db.exec(`INSERT INTO "UserMedia" ("id", "userId", "mediaType", "title", "status", "updatedAt") VALUES ('m1', 'u1', 'movie', 'X', 'completed', ${future})`);
    db.exec(`DELETE FROM "SyncState" WHERE "key" = 'applying'`);
    db.exec(`DELETE FROM "UserMedia" WHERE "id" = 'm1'`);
    const [insert, del] = journal();
    expect(insert).toMatchObject({ op: "upsert", origin: "device-9" });
    expect(del).toMatchObject({ op: "delete", origin: null, userId: "u1" });
    expect(Number(del.changedAt)).toBe(future);
  });

  it("leaves running sessions out of the journal until they finish", () => {
    runMigrations(db, { targetVersion: 5, migrations: MIGRATIONS, logger: () => {} });
    db.exec(`INSERT INTO "User" ("id", "email") VALUES ('u1', 'a@test.local')`);
    db.exec(`INSERT INTO "UserMedia" ("id", "userId", "mediaType", "title", "status", "updatedAt") VALUES ('m1', 'u1', 'tv', 'X', 'in_progress', 1)`);
    db.exec(`DELETE FROM "SyncChange"`);
    db.exec(`INSERT INTO "ActivitySession" ("id", "userId", "userMediaId", "startedAt", "status", "updatedAt") VALUES ('s1', 'u1', 'm1', 1, 'active', 1)`);
    db.exec(`UPDATE "ActivitySession" SET "activeSeconds" = 30, "status" = 'paused' WHERE "id" = 's1'`);
    expect(journal()).toEqual([]);
    db.exec(`UPDATE "ActivitySession" SET "status" = 'completed', "endedAt" = 2 WHERE "id" = 's1'`);
    expect(journal().map((r) => [r.entity, r.op])).toEqual([["ActivitySession", "upsert"]]);
  });

  it("keeps ActivityEvent rows immutable except for an id change made while merging titles", () => {
    runMigrations(db, { targetVersion: 5, migrations: MIGRATIONS, logger: () => {} });
    db.exec(`INSERT INTO "User" ("id", "email") VALUES ('u1', 'a@test.local')`);
    db.exec(`INSERT INTO "UserMedia" ("id", "userId", "mediaType", "title", "status", "updatedAt") VALUES ('m1', 'u1', 'tv', 'X', 'in_progress', 1)`);
    db.exec(`INSERT INTO "ActivitySession" ("id", "userId", "userMediaId", "startedAt", "status", "updatedAt") VALUES ('s1', 'u1', 'm1', 1, 'completed', 1)`);
    db.exec(
      `INSERT INTO "ActivityEvent" ("id", "sessionId", "userId", "userMediaId", "eventType", "sequenceNumber", "clientNonce", "timestamp", "durationSeconds", "isFocused") VALUES ('e1', 's1', 'u1', 'm1', 'START', 1, 'n1', 1, 0, 1)`
    );
    expect(() => db.exec(`UPDATE "ActivityEvent" SET "durationSeconds" = 5 WHERE "id" = 'e1'`)).toThrow(/immutable/);
    expect(() => db.exec(`UPDATE "UserMedia" SET "id" = 'm2' WHERE "id" = 'm1'`)).toThrow(/immutable/);

    db.exec(`INSERT INTO "SyncState" ("key", "value") VALUES ('rekey', '1')`);
    db.exec(`UPDATE "UserMedia" SET "id" = 'm2' WHERE "id" = 'm1'`);
    expect(() => db.exec(`UPDATE "ActivityEvent" SET "durationSeconds" = 5 WHERE "id" = 'e1'`)).toThrow(/immutable/);
    db.exec(`DELETE FROM "SyncState" WHERE "key" = 'rekey'`);
    expect((db.prepare(`SELECT "userMediaId" FROM "ActivityEvent" WHERE "id" = 'e1'`).get() as Record<string, unknown>).userMediaId).toBe("m2");
    expect((db.prepare(`SELECT "userMediaId" FROM "ActivitySession" WHERE "id" = 's1'`).get() as Record<string, unknown>).userMediaId).toBe("m2");
  });
});
