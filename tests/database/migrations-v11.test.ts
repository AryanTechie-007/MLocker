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
  MEDIA_HISTORY_V4_MIGRATION_SQL,
  MEDIA_HISTORY_V4_MIGRATION_CHECKSUM,
  getMigrationChecksum,
} from "../../electron/database/migrations";
import {
  runMigrations,
  getSchemaVersion,
  getTableNames,
  MigrationError,
} from "../../electron/database/migrator";

describe("Schema version 11: v4.0 Title-Unit-Event architecture", () => {
  let dir: string;
  let db: SqliteDb;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "mlocker-v11-test-"));
    db = new DatabaseSync(path.join(dir, "v11.db"));
    db.exec("PRAGMA foreign_keys = ON;");
  });

  afterEach(() => {
    try {
      db.close();
    } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("registers migration v11 with authentic SHA-256 checksum", () => {
    expect(LATEST_SCHEMA_VERSION).toBe(11);
    const m11 = MIGRATIONS.find((m) => m.version === 11);
    expect(m11?.name).toBe("20261227000000_media_history_v4");
    expect(m11?.checksum).toBe(getMigrationChecksum(MEDIA_HISTORY_V4_MIGRATION_SQL));
    expect(MEDIA_HISTORY_V4_MIGRATION_CHECKSUM).toBe(m11?.checksum);
  });

  it("upgrades v10 database with existing library/progress/ratings to v11 intact", () => {
    runMigrations(db, { targetVersion: 10, migrations: MIGRATIONS, logger: () => {} });
    const now = Date.now();
    db.prepare(`INSERT INTO "User" ("id", "email", "createdAt") VALUES (?, ?, ?)`).run(
      "u1",
      "u1@test.local",
      now
    );
    db.prepare(`INSERT INTO "User" ("id", "email", "createdAt") VALUES (?, ?, ?)`).run(
      "u2",
      "u2@test.local",
      now
    );
    db.prepare(
      `INSERT INTO "UserMedia" ("id", "userId", "mediaType", "title", "status", "watchedEpisodes", "createdAt", "updatedAt")
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run("m1", "u1", "anime", "Frieren", "in_progress", 12, now, now);
    db.prepare(
      `INSERT INTO "ProgressLog" ("id", "userId", "userMediaId", "field", "previousValue", "newValue", "recordedAt")
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run("pl1", "u1", "m1", "watchedEpisodes", "11", "12", now);

    runMigrations(db, { targetVersion: 11, migrations: MIGRATIONS, logger: () => {} });
    expect(getSchemaVersion(db)).toBe(11);

    const integrity = db.prepare("PRAGMA integrity_check").all() as { integrity_check: string }[];
    expect(integrity[0]?.integrity_check).toBe("ok");

    const tables = getTableNames(db);
    expect(tables).toContain("MediaProviderRef");
    expect(tables).toContain("MediaUnit");
    expect(tables).toContain("MediaEvent");

    const media = db
      .prepare(`SELECT "watchedEpisodes", "repeatCount", "lastActivityAt" FROM "UserMedia" WHERE "id" = 'm1'`)
      .get() as { watchedEpisodes: number; repeatCount: number; lastActivityAt: number | null };
    expect(media).toEqual({ watchedEpisodes: 12, repeatCount: 0, lastActivityAt: null });

    // Composite FK rejects cross-user MediaUnit and MediaEvent writes
    expect(() =>
      db.prepare(
        `INSERT INTO "MediaUnit" ("id", "userId", "userMediaId", "unitKey", "kind", "number", "createdAt", "updatedAt")
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run("mu-idor", "u2", "m1", "anime:episode:1", "episode", 1, now, now)
    ).toThrow(/FOREIGN KEY/);

    expect(() =>
      db.prepare(
        `INSERT INTO "MediaEvent" ("id", "userId", "userMediaId", "type", "cycle", "occurredAt", "originDeviceId", "createdAt")
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run("me-idor", "u2", "m1", "completed", 1, now, "test", now)
    ).toThrow(/FOREIGN KEY/);
  });

  it("refuses downgrades from v11 to v10", () => {
    runMigrations(db, { targetVersion: 11, migrations: MIGRATIONS, logger: () => {} });
    expect(() =>
      runMigrations(db, { targetVersion: 10, migrations: MIGRATIONS, logger: () => {} })
    ).toThrow(MigrationError);
    expect(getSchemaVersion(db)).toBe(11);
  });
});
