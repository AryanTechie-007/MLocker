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
  ECOSYSTEM_MIGRATION_SQL,
  ECOSYSTEM_MIGRATION_CHECKSUM,
  getMigrationChecksum,
} from "../../electron/database/migrations";
import { runMigrations, getSchemaVersion } from "../../electron/database/migrator";

describe("Schema version 8: local-only ecosystem tables", () => {
  let dir: string;
  let db: SqliteDb;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "mlocker-v8-test-"));
    db = new DatabaseSync(path.join(dir, "v8.db"));
    db.exec("PRAGMA foreign_keys = ON;");
  });

  afterEach(() => {
    try {
      db.close();
    } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("registers migration v8 with authentic SHA-256 checksum", () => {
    expect(LATEST_SCHEMA_VERSION).toBeGreaterThanOrEqual(8);
    const m8 = MIGRATIONS.find((m) => m.version === 8);
    expect(m8?.name).toBe("20261224000000_ecosystem");
    expect(m8?.checksum).toBe(getMigrationChecksum(ECOSYSTEM_MIGRATION_SQL));
    expect(ECOSYSTEM_MIGRATION_CHECKSUM).toBe(m8?.checksum);
  });

  it("upgrades from v7 cleanly while preserving existing rows and enforcing cascades", () => {
    runMigrations(db, { targetVersion: 7, migrations: MIGRATIONS, logger: () => {} });
    db.exec(`INSERT INTO "User" ("id", "email") VALUES ('u1', 'u1@test.local')`);
    db.exec(`INSERT INTO "UserMedia" ("id", "userId", "mediaType", "title", "status", "updatedAt") VALUES ('m1', 'u1', 'anime', 'Cyberpunk: Edgerunners', 'completed', 1700000000000)`);
    db.exec(`INSERT INTO "ActivitySession" ("id", "userId", "userMediaId", "startedAt", "activeSeconds", "status", "updatedAt") VALUES ('s1', 'u1', 'm1', 1700000000000, 1200, 'completed', 1700000000000)`);

    runMigrations(db, { targetVersion: 8, migrations: MIGRATIONS, logger: () => {} });
    expect(getSchemaVersion(db)).toBe(8);

    const media = db.prepare(`SELECT "title", "formatTag", "structuredRatings" FROM "UserMedia" WHERE "id" = 'm1'`).get() as Record<string, unknown>;
    expect(media.title).toBe("Cyberpunk: Edgerunners");
    expect(media.formatTag).toBeNull();

    const sess = db.prepare(`SELECT "isPrivate", "confidenceLevel" FROM "ActivitySession" WHERE "id" = 's1'`).get() as Record<string, unknown>;
    expect(sess.isPrivate).toBe(0);
    expect(sess.confidenceLevel).toBe("observed");

    db.exec(`INSERT INTO "JournalEntry" ("id", "userId", "userMediaId", "body", "updatedAt") VALUES ('j1', 'u1', 'm1', 'Great finale', 1700000000000)`);
    db.exec(`INSERT INTO "RatingHistory" ("id", "userId", "userMediaId", "rating") VALUES ('r1', 'u1', 'm1', 9.5)`);
    db.exec(`INSERT INTO "Franchise" ("id", "userId", "name", "updatedAt") VALUES ('f1', 'u1', 'Cyberpunk', 1700000000000)`);
    db.exec(`INSERT INTO "FranchiseEntry" ("id", "franchiseId", "userMediaId", "title") VALUES ('fe1', 'f1', 'm1', 'Edgerunners')`);

    // Deleting UserMedia cascades JournalEntry & RatingHistory, sets FranchiseEntry.userMediaId NULL
    db.exec(`DELETE FROM "UserMedia" WHERE "id" = 'm1'`);
    expect((db.prepare(`SELECT COUNT(*) AS c FROM "JournalEntry"`).get() as { c: number }).c).toBe(0);
    expect((db.prepare(`SELECT COUNT(*) AS c FROM "RatingHistory"`).get() as { c: number }).c).toBe(0);
    expect((db.prepare(`SELECT "userMediaId" FROM "FranchiseEntry" WHERE "id" = 'fe1'`).get() as { userMediaId: string | null }).userMediaId).toBeNull();
  });
});
