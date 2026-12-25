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
  USERNAME_MIGRATION_SQL,
  USERNAME_MIGRATION_CHECKSUM,
  getMigrationChecksum,
} from "../../electron/database/migrations";
import { runMigrations, getSchemaVersion } from "../../electron/database/migrator";

describe("Schema version 9: optional unique username", () => {
  let dir: string;
  let db: SqliteDb;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "mlocker-v9-test-"));
    db = new DatabaseSync(path.join(dir, "v9.db"));
    db.exec("PRAGMA foreign_keys = ON;");
  });

  afterEach(() => {
    try {
      db.close();
    } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("registers migration v9 with authentic SHA-256 checksum", () => {
    expect(LATEST_SCHEMA_VERSION).toBeGreaterThanOrEqual(9);
    const m9 = MIGRATIONS.find((m) => m.version === 9);
    expect(m9?.name).toBe("20261224010000_username");
    expect(m9?.checksum).toBe(getMigrationChecksum(USERNAME_MIGRATION_SQL));
    expect(USERNAME_MIGRATION_CHECKSUM).toBe(m9?.checksum);
  });

  it("upgrades from v8 preserving existing accounts and enforcing unique non-null usernames", () => {
    runMigrations(db, { targetVersion: 8, migrations: MIGRATIONS, logger: () => {} });
    db.exec(`INSERT INTO "User" ("id", "email") VALUES ('u1', 'u1@test.local'), ('u2', 'u2@test.local')`);

    runMigrations(db, { targetVersion: 9, migrations: MIGRATIONS, logger: () => {} });
    expect(getSchemaVersion(db)).toBe(9);

    // Existing users keep null username without conflict
    db.exec(`UPDATE "User" SET "username" = 'aryan_07' WHERE "id" = 'u1'`);
    expect(() => db.exec(`UPDATE "User" SET "username" = 'aryan_07' WHERE "id" = 'u2'`)).toThrow(/UNIQUE/);
  });
});
