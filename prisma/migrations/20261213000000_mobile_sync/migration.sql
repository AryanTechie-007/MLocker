-- AlterTable Device: track optional platform identifier (e.g. "android")
ALTER TABLE "Device" ADD COLUMN "platform" TEXT;

-- CreateTable UserSyncConfig
CREATE TABLE "UserSyncConfig" (
    "userId" TEXT NOT NULL PRIMARY KEY,
    "syncNamespaceId" TEXT NOT NULL,
    "desktopDeviceId" TEXT NOT NULL,
    "folderKeyCipher" TEXT NOT NULL,
    "syncFolderPath" TEXT,
    "lanSyncEnabled" BOOLEAN NOT NULL DEFAULT true,
    "lanSyncPort" INTEGER NOT NULL DEFAULT 47832,
    "outgoingFolderSeq" INTEGER NOT NULL DEFAULT 0,
    "exportedUpTo" INTEGER NOT NULL DEFAULT 0,
    "peerFolderCursors" TEXT,
    "lastFolderSyncAt" DATETIME,
    "lastFolderError" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "UserSyncConfig_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable SyncPeerCursor
CREATE TABLE "SyncPeerCursor" (
    "deviceId" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "lastLanCursor" INTEGER NOT NULL DEFAULT 0,
    "lastSyncAt" DATETIME,
    "lastError" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "SyncPeerCursor_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable SyncChange
CREATE TABLE "SyncChange" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "userId" TEXT,
    "op" TEXT NOT NULL,
    "origin" TEXT,
    "changedAt" DATETIME NOT NULL
);

-- CreateTable SyncState
CREATE TABLE "SyncState" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL
);

-- CreateTable SyncTombstone
CREATE TABLE "SyncTombstone" (
    "userId" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "deletedAt" DATETIME NOT NULL,
    "originDeviceId" TEXT,
    PRIMARY KEY ("userId", "entity", "entityId")
);

-- CreateTable SyncIdAlias
CREATE TABLE "SyncIdAlias" (
    "userId" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "aliasId" TEXT NOT NULL,
    "canonicalId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("userId", "entity", "aliasId")
);

-- CreateIndex
CREATE UNIQUE INDEX "UserSyncConfig_syncNamespaceId_key" ON "UserSyncConfig"("syncNamespaceId");

-- CreateIndex
CREATE INDEX "SyncPeerCursor_userId_idx" ON "SyncPeerCursor"("userId");

-- CreateIndex
CREATE INDEX "SyncChange_userId_id_idx" ON "SyncChange"("userId", "id");

-- CreateIndex
CREATE INDEX "SyncChange_entity_entityId_idx" ON "SyncChange"("entity", "entityId");

-- CreateIndex
CREATE INDEX "SyncTombstone_userId_deletedAt_idx" ON "SyncTombstone"("userId", "deletedAt");

-- CreateIndex
CREATE INDEX "SyncIdAlias_userId_canonicalId_idx" ON "SyncIdAlias"("userId", "canonicalId");

-- Local-only P2P sync journal & tombstone triggers.
-- When applying changes from a peer device, SyncState.applying holds its
-- deviceId so those changes are not echoed back to the sender or exported as
-- local folder deltas.

CREATE TRIGGER "sync_UserMedia_insert" AFTER INSERT ON "UserMedia"
FOR EACH ROW
BEGIN
    DELETE FROM "SyncTombstone"
    WHERE "userId" = NEW."userId" AND "entity" = 'UserMedia' AND "entityId" = NEW."id";
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    VALUES ('UserMedia', NEW."id", NEW."userId", 'upsert', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER));
END;

CREATE TRIGGER "sync_UserMedia_update" AFTER UPDATE ON "UserMedia"
FOR EACH ROW
BEGIN
    DELETE FROM "SyncTombstone"
    WHERE "userId" = NEW."userId" AND "entity" = 'UserMedia' AND "entityId" = NEW."id";
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    SELECT 'UserMedia', OLD."id", OLD."userId", 'delete', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER)
    WHERE OLD."id" <> NEW."id";
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    VALUES ('UserMedia', NEW."id", NEW."userId", 'upsert', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER));
END;

CREATE TRIGGER "sync_UserMedia_delete" AFTER DELETE ON "UserMedia"
FOR EACH ROW
BEGIN
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    VALUES (
        'UserMedia',
        OLD."id",
        OLD."userId",
        'delete',
        (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'),
        MAX(
            CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER),
            COALESCE(CASE WHEN typeof(OLD."updatedAt") = 'integer' THEN OLD."updatedAt" ELSE CAST(ROUND((julianday(OLD."updatedAt") - 2440587.5) * 86400000.0) AS INTEGER) END, 0)
        )
    );
    INSERT OR REPLACE INTO "SyncTombstone" ("userId", "entity", "entityId", "deletedAt", "originDeviceId")
    VALUES (
        OLD."userId",
        'UserMedia',
        OLD."id",
        MAX(
            CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER),
            COALESCE(CASE WHEN typeof(OLD."updatedAt") = 'integer' THEN OLD."updatedAt" ELSE CAST(ROUND((julianday(OLD."updatedAt") - 2440587.5) * 86400000.0) AS INTEGER) END, 0)
        ),
        (SELECT "value" FROM "SyncState" WHERE "key" = 'applying')
    );
END;

CREATE TRIGGER "sync_MediaSource_insert" AFTER INSERT ON "MediaSource"
FOR EACH ROW
BEGIN
    DELETE FROM "SyncTombstone"
    WHERE "userId" = (SELECT "userId" FROM "UserMedia" WHERE "id" = NEW."userMediaId")
      AND "entity" = 'MediaSource'
      AND "entityId" = NEW."id";
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    VALUES ('MediaSource', NEW."id", (SELECT "userId" FROM "UserMedia" WHERE "id" = NEW."userMediaId"), 'upsert', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER));
END;

CREATE TRIGGER "sync_MediaSource_update" AFTER UPDATE ON "MediaSource"
FOR EACH ROW
BEGIN
    DELETE FROM "SyncTombstone"
    WHERE "userId" = (SELECT "userId" FROM "UserMedia" WHERE "id" = NEW."userMediaId")
      AND "entity" = 'MediaSource'
      AND "entityId" = NEW."id";
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    SELECT 'MediaSource', OLD."id", (SELECT "userId" FROM "UserMedia" WHERE "id" = OLD."userMediaId"), 'delete', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER)
    WHERE OLD."id" <> NEW."id";
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    VALUES ('MediaSource', NEW."id", (SELECT "userId" FROM "UserMedia" WHERE "id" = NEW."userMediaId"), 'upsert', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER));
END;

CREATE TRIGGER "sync_MediaSource_delete" AFTER DELETE ON "MediaSource"
FOR EACH ROW
BEGIN
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    VALUES (
        'MediaSource',
        OLD."id",
        (SELECT "userId" FROM "UserMedia" WHERE "id" = OLD."userMediaId"),
        'delete',
        (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'),
        MAX(
            CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER),
            COALESCE(CASE WHEN typeof(OLD."updatedAt") = 'integer' THEN OLD."updatedAt" ELSE CAST(ROUND((julianday(OLD."updatedAt") - 2440587.5) * 86400000.0) AS INTEGER) END, 0)
        )
    );
    INSERT OR REPLACE INTO "SyncTombstone" ("userId", "entity", "entityId", "deletedAt", "originDeviceId")
    SELECT
        "userId",
        'MediaSource',
        OLD."id",
        MAX(
            CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER),
            COALESCE(CASE WHEN typeof(OLD."updatedAt") = 'integer' THEN OLD."updatedAt" ELSE CAST(ROUND((julianday(OLD."updatedAt") - 2440587.5) * 86400000.0) AS INTEGER) END, 0)
        ),
        (SELECT "value" FROM "SyncState" WHERE "key" = 'applying')
    FROM "UserMedia"
    WHERE "id" = OLD."userMediaId";
END;

CREATE TRIGGER "sync_Collection_insert" AFTER INSERT ON "Collection"
FOR EACH ROW
BEGIN
    DELETE FROM "SyncTombstone"
    WHERE "userId" = NEW."userId" AND "entity" = 'Collection' AND "entityId" = NEW."id";
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    VALUES ('Collection', NEW."id", NEW."userId", 'upsert', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER));
END;

CREATE TRIGGER "sync_Collection_update" AFTER UPDATE ON "Collection"
FOR EACH ROW
BEGIN
    DELETE FROM "SyncTombstone"
    WHERE "userId" = NEW."userId" AND "entity" = 'Collection' AND "entityId" = NEW."id";
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    SELECT 'Collection', OLD."id", OLD."userId", 'delete', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER)
    WHERE OLD."id" <> NEW."id";
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    VALUES ('Collection', NEW."id", NEW."userId", 'upsert', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER));
END;

CREATE TRIGGER "sync_Collection_delete" AFTER DELETE ON "Collection"
FOR EACH ROW
BEGIN
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    VALUES (
        'Collection',
        OLD."id",
        OLD."userId",
        'delete',
        (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'),
        MAX(
            CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER),
            COALESCE(CASE WHEN typeof(OLD."updatedAt") = 'integer' THEN OLD."updatedAt" ELSE CAST(ROUND((julianday(OLD."updatedAt") - 2440587.5) * 86400000.0) AS INTEGER) END, 0)
        )
    );
    INSERT OR REPLACE INTO "SyncTombstone" ("userId", "entity", "entityId", "deletedAt", "originDeviceId")
    VALUES (
        OLD."userId",
        'Collection',
        OLD."id",
        MAX(
            CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER),
            COALESCE(CASE WHEN typeof(OLD."updatedAt") = 'integer' THEN OLD."updatedAt" ELSE CAST(ROUND((julianday(OLD."updatedAt") - 2440587.5) * 86400000.0) AS INTEGER) END, 0)
        ),
        (SELECT "value" FROM "SyncState" WHERE "key" = 'applying')
    );
END;

CREATE TRIGGER "sync_CollectionItem_insert" AFTER INSERT ON "CollectionItem"
FOR EACH ROW
BEGIN
    DELETE FROM "SyncTombstone"
    WHERE "userId" = (SELECT "userId" FROM "Collection" WHERE "id" = NEW."collectionId")
      AND "entity" = 'CollectionItem'
      AND "entityId" = NEW."id";
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    VALUES ('CollectionItem', NEW."id", (SELECT "userId" FROM "Collection" WHERE "id" = NEW."collectionId"), 'upsert', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER));
END;

CREATE TRIGGER "sync_CollectionItem_update" AFTER UPDATE ON "CollectionItem"
FOR EACH ROW
BEGIN
    DELETE FROM "SyncTombstone"
    WHERE "userId" = (SELECT "userId" FROM "Collection" WHERE "id" = NEW."collectionId")
      AND "entity" = 'CollectionItem'
      AND "entityId" = NEW."id";
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    SELECT 'CollectionItem', OLD."id", (SELECT "userId" FROM "Collection" WHERE "id" = OLD."collectionId"), 'delete', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER)
    WHERE OLD."id" <> NEW."id";
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    VALUES ('CollectionItem', NEW."id", (SELECT "userId" FROM "Collection" WHERE "id" = NEW."collectionId"), 'upsert', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER));
END;

CREATE TRIGGER "sync_CollectionItem_delete" AFTER DELETE ON "CollectionItem"
FOR EACH ROW
BEGIN
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    VALUES (
        'CollectionItem',
        OLD."id",
        (SELECT "userId" FROM "Collection" WHERE "id" = OLD."collectionId"),
        'delete',
        (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'),
        MAX(
            CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER),
            COALESCE(CASE WHEN typeof(OLD."createdAt") = 'integer' THEN OLD."createdAt" ELSE CAST(ROUND((julianday(OLD."createdAt") - 2440587.5) * 86400000.0) AS INTEGER) END, 0)
        )
    );
    INSERT OR REPLACE INTO "SyncTombstone" ("userId", "entity", "entityId", "deletedAt", "originDeviceId")
    SELECT
        "userId",
        'CollectionItem',
        OLD."id",
        MAX(
            CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER),
            COALESCE(CASE WHEN typeof(OLD."createdAt") = 'integer' THEN OLD."createdAt" ELSE CAST(ROUND((julianday(OLD."createdAt") - 2440587.5) * 86400000.0) AS INTEGER) END, 0)
        ),
        (SELECT "value" FROM "SyncState" WHERE "key" = 'applying')
    FROM "Collection"
    WHERE "id" = OLD."collectionId";
END;

CREATE TRIGGER "sync_ActivitySession_insert" AFTER INSERT ON "ActivitySession"
FOR EACH ROW
WHEN NEW."status" NOT IN ('active', 'paused')
BEGIN
    DELETE FROM "SyncTombstone"
    WHERE "userId" = NEW."userId" AND "entity" = 'ActivitySession' AND "entityId" = NEW."id";
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    VALUES ('ActivitySession', NEW."id", NEW."userId", 'upsert', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER));
END;

CREATE TRIGGER "sync_ActivitySession_update" AFTER UPDATE ON "ActivitySession"
FOR EACH ROW
WHEN NEW."status" NOT IN ('active', 'paused')
BEGIN
    DELETE FROM "SyncTombstone"
    WHERE "userId" = NEW."userId" AND "entity" = 'ActivitySession' AND "entityId" = NEW."id";
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    SELECT 'ActivitySession', OLD."id", OLD."userId", 'delete', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER)
    WHERE OLD."id" <> NEW."id";
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    VALUES ('ActivitySession', NEW."id", NEW."userId", 'upsert', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER));
END;

CREATE TRIGGER "sync_ActivitySession_delete" AFTER DELETE ON "ActivitySession"
FOR EACH ROW
WHEN OLD."status" NOT IN ('active', 'paused')
BEGIN
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    VALUES (
        'ActivitySession',
        OLD."id",
        OLD."userId",
        'delete',
        (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'),
        MAX(
            CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER),
            COALESCE(CASE WHEN typeof(OLD."updatedAt") = 'integer' THEN OLD."updatedAt" ELSE CAST(ROUND((julianday(OLD."updatedAt") - 2440587.5) * 86400000.0) AS INTEGER) END, 0)
        )
    );
    INSERT OR REPLACE INTO "SyncTombstone" ("userId", "entity", "entityId", "deletedAt", "originDeviceId")
    VALUES (
        OLD."userId",
        'ActivitySession',
        OLD."id",
        MAX(
            CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER),
            COALESCE(CASE WHEN typeof(OLD."updatedAt") = 'integer' THEN OLD."updatedAt" ELSE CAST(ROUND((julianday(OLD."updatedAt") - 2440587.5) * 86400000.0) AS INTEGER) END, 0)
        ),
        (SELECT "value" FROM "SyncState" WHERE "key" = 'applying')
    );
END;

-- ActivityEvent stays immutable, except when canonical deduplication rekeys a
-- parent UserMedia row inside a SyncState 'rekey' transaction and ON UPDATE CASCADE
-- updates userMediaId.
DROP TRIGGER IF EXISTS "trg_activityevent_prevent_update";
CREATE TRIGGER "trg_activityevent_prevent_update"
BEFORE UPDATE ON "ActivityEvent"
FOR EACH ROW
WHEN NOT (
    EXISTS (SELECT 1 FROM "SyncState" WHERE "key" = 'rekey')
    AND NEW."id" = OLD."id"
    AND NEW."userId" = OLD."userId"
    AND NEW."clientNonce" = OLD."clientNonce"
    AND NEW."eventType" = OLD."eventType"
    AND NEW."sequenceNumber" IS OLD."sequenceNumber"
    AND NEW."durationSeconds" = OLD."durationSeconds"
    AND NEW."isFocused" = OLD."isFocused"
    AND NEW."timestamp" = OLD."timestamp"
    AND NEW."createdAt" = OLD."createdAt"
)
BEGIN
    SELECT RAISE(ABORT, 'ActivityEvent rows are immutable and cannot be updated');
END;
