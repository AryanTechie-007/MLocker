import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import type { DatabaseSync as SqliteDb } from "node:sqlite";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require("node:sqlite");

import {
  MIGRATIONS,
  LATEST_SCHEMA_VERSION,
  PROGRESS_LOG_MIGRATION_SQL,
  PROGRESS_LOG_MIGRATION_CHECKSUM,
  getMigrationChecksum,
} from "../../electron/database/migrations";
import {
  runMigrations,
  getSchemaVersion,
  getTableNames,
  MigrationError,
} from "../../electron/database/migrator";

describe("Schema version 10: ProgressLog and full v1 -> v10 upgrade integrity", () => {
  let dir: string;
  let db: SqliteDb;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "mlocker-v10-test-"));
    db = new DatabaseSync(path.join(dir, "v10.db"));
    db.exec("PRAGMA foreign_keys = ON;");
  });

  afterEach(() => {
    try {
      db.close();
    } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("registers migration v10 with authentic SHA-256 checksum", () => {
    expect(LATEST_SCHEMA_VERSION).toBeGreaterThanOrEqual(10);
    const m10 = MIGRATIONS.find((m) => m.version === 10);
    expect(m10?.name).toBe("20261225000000_progress_log");
    expect(m10?.checksum).toBe(getMigrationChecksum(PROGRESS_LOG_MIGRATION_SQL));
    expect(PROGRESS_LOG_MIGRATION_CHECKSUM).toBe(m10?.checksum);
  });

  it("upgrades seeded v1 data cleanly to v10 with zero data loss and intact foreign keys", () => {
    runMigrations(db, { targetVersion: 1, migrations: MIGRATIONS, logger: () => {} });
    expect(getSchemaVersion(db)).toBe(1);

    const now = Date.now();
    db.prepare(
      `INSERT INTO "User" ("id", "name", "email", "createdAt") VALUES (?, ?, ?, ?)`
    ).run("u1", "Aryan", "aryan@test.local", now);
    db.prepare(
      `INSERT INTO "UserMedia" ("id", "userId", "mediaType", "title", "status", "rating", "watchedEpisodes", "totalEpisodes", "createdAt", "updatedAt")
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run("m1", "u1", "anime", "Attack on Titan", "in_progress", 9.5, 42, 89, now, now);
    db.prepare(
      `INSERT INTO "Collection" ("id", "userId", "name", "createdAt", "updatedAt")
       VALUES (?, ?, ?, ?, ?)`
    ).run("c1", "u1", "Favorites", now, now);
    db.prepare(
      `INSERT INTO "CollectionItem" ("id", "collectionId", "userMediaId", "order", "createdAt")
       VALUES (?, ?, ?, ?, ?)`
    ).run("ci1", "c1", "m1", 0, now);

    const result = runMigrations(db, {
      targetVersion: 10,
      migrations: MIGRATIONS,
      logger: () => {},
    });
    expect(result.initialVersion).toBe(1);
    expect(result.finalVersion).toBe(10);
    expect(result.appliedCount).toBe(9);
    expect(getSchemaVersion(db)).toBe(10);

    const integrity = db.prepare("PRAGMA integrity_check").all() as { integrity_check: string }[];
    expect(integrity[0]?.integrity_check).toBe("ok");

    // Verify all seeded records survived untouched
    const user = db.prepare(`SELECT "id", "name", "email", "username" FROM "User" WHERE "id" = 'u1'`).get() as {
      id: string;
      name: string;
      email: string;
      username: string | null;
    };
    expect(user).toEqual({ id: "u1", name: "Aryan", email: "aryan@test.local", username: null });

    const media = db
      .prepare(`SELECT "id", "title", "rating", "watchedEpisodes", "totalEpisodes" FROM "UserMedia" WHERE "id" = 'm1'`)
      .get() as { id: string; title: string; rating: number; watchedEpisodes: number; totalEpisodes: number };
    expect(media).toEqual({
      id: "m1",
      title: "Attack on Titan",
      rating: 9.5,
      watchedEpisodes: 42,
      totalEpisodes: 89,
    });

    const colItem = db
      .prepare(`SELECT "collectionId", "userMediaId" FROM "CollectionItem" WHERE "id" = 'ci1'`)
      .get() as { collectionId: string; userMediaId: string };
    expect(colItem).toEqual({ collectionId: "c1", userMediaId: "m1" });

    // Verify all expected v10 tables exist and ProgressLog works with FKs
    const tables = getTableNames(db);
    for (const req of [
      "MediaSource",
      "ActivitySession",
      "ActivityEvent",
      "Device",
      "UserSyncConfig",
      "SyncChange",
      "RatingHistory",
      "JournalEntry",
      "SmartCollection",
      "CustomAchievement",
      "ProgressLog",
    ]) {
      expect(tables).toContain(req);
    }

    db.prepare(
      `INSERT INTO "ProgressLog" ("id", "userId", "userMediaId", "field", "previousValue", "newValue", "note", "recordedAt")
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run("pl1", "u1", "m1", "watchedEpisodes", "42", "43", "Great episode", now);
    const pl = db.prepare(`SELECT "field", "previousValue", "newValue" FROM "ProgressLog" WHERE "id" = 'pl1'`).get() as {
      field: string;
      previousValue: string;
      newValue: string;
    };
    expect(pl).toEqual({ field: "watchedEpisodes", previousValue: "42", newValue: "43" });

    // Composite FK prevents linking a ProgressLog entry to another user's media item
    db.prepare(`INSERT INTO "User" ("id", "name", "email", "createdAt") VALUES (?, ?, ?, ?)`).run(
      "u2",
      "Other",
      "other@test.local",
      now
    );
    expect(() =>
      db.prepare(
        `INSERT INTO "ProgressLog" ("id", "userId", "userMediaId", "field", "newValue", "recordedAt")
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run("pl-idor", "u2", "m1", "watchedEpisodes", "99", now)
    ).toThrow(/FOREIGN KEY/);
  });

  it("refuses schema downgrades without altering PRAGMA user_version", () => {
    runMigrations(db, { targetVersion: 10, migrations: MIGRATIONS, logger: () => {} });
    expect(() =>
      runMigrations(db, { targetVersion: 9, migrations: MIGRATIONS, logger: () => {} })
    ).toThrow(MigrationError);
    expect(getSchemaVersion(db)).toBe(10);
  });
});
