-- CreateTable
CREATE TABLE "SyncChange" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "userId" TEXT,
    "op" TEXT NOT NULL,
    "origin" TEXT,
    "changedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "SyncState" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "SyncConnection" (
    "userId" TEXT NOT NULL PRIMARY KEY,
    "serverUrl" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "deviceName" TEXT NOT NULL,
    "tokenCipher" TEXT NOT NULL,
    "cursor" INTEGER NOT NULL DEFAULT 0,
    "pushedUpTo" INTEGER NOT NULL DEFAULT 0,
    "lastSyncAt" DATETIME,
    "lastError" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SyncConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "SyncChange_userId_id_idx" ON "SyncChange"("userId", "id");

-- CreateIndex
CREATE INDEX "SyncChange_entity_entityId_idx" ON "SyncChange"("entity", "entityId");

-- Sync journal triggers: every insert/update/delete of a synced row is
-- recorded in SyncChange. While changes from another device are being applied,
-- SyncState.applying holds where they came from and is copied into origin.
-- Sessions are journaled once sealed (in-progress ones change every 15 s).

CREATE TRIGGER "sync_UserMedia_insert" AFTER INSERT ON "UserMedia"
FOR EACH ROW
BEGIN
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    VALUES ('UserMedia', NEW."id", NEW."userId", 'upsert', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER));
END;

CREATE TRIGGER "sync_UserMedia_update" AFTER UPDATE ON "UserMedia"
FOR EACH ROW
BEGIN
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    SELECT 'UserMedia', OLD."id", OLD."userId", 'delete', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER)
    WHERE OLD."id" <> NEW."id";
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    VALUES ('UserMedia', NEW."id", NEW."userId", 'upsert', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER));
END;

-- A delete is stamped no earlier than the version of the row it removed, so
-- it always beats the copy it deleted (even if that clock ran ahead), while a
-- later edit made elsewhere still wins.
CREATE TRIGGER "sync_UserMedia_delete" AFTER DELETE ON "UserMedia"
FOR EACH ROW
BEGIN
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    VALUES ('UserMedia', OLD."id", OLD."userId", 'delete', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER), COALESCE(CASE WHEN typeof(OLD."updatedAt") = 'integer' THEN OLD."updatedAt" ELSE CAST(ROUND((julianday(OLD."updatedAt") - 2440587.5) * 86400000.0) AS INTEGER) END, 0)));
END;

CREATE TRIGGER "sync_MediaSource_insert" AFTER INSERT ON "MediaSource"
FOR EACH ROW
BEGIN
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    VALUES ('MediaSource', NEW."id", (SELECT "userId" FROM "UserMedia" WHERE "id" = NEW."userMediaId"), 'upsert', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER));
END;

CREATE TRIGGER "sync_MediaSource_update" AFTER UPDATE ON "MediaSource"
FOR EACH ROW
BEGIN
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
    VALUES ('MediaSource', OLD."id", (SELECT "userId" FROM "UserMedia" WHERE "id" = OLD."userMediaId"), 'delete', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER), COALESCE(CASE WHEN typeof(OLD."updatedAt") = 'integer' THEN OLD."updatedAt" ELSE CAST(ROUND((julianday(OLD."updatedAt") - 2440587.5) * 86400000.0) AS INTEGER) END, 0)));
END;

CREATE TRIGGER "sync_Collection_insert" AFTER INSERT ON "Collection"
FOR EACH ROW
BEGIN
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    VALUES ('Collection', NEW."id", NEW."userId", 'upsert', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER));
END;

CREATE TRIGGER "sync_Collection_update" AFTER UPDATE ON "Collection"
FOR EACH ROW
BEGIN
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
    VALUES ('Collection', OLD."id", OLD."userId", 'delete', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER), COALESCE(CASE WHEN typeof(OLD."updatedAt") = 'integer' THEN OLD."updatedAt" ELSE CAST(ROUND((julianday(OLD."updatedAt") - 2440587.5) * 86400000.0) AS INTEGER) END, 0)));
END;

CREATE TRIGGER "sync_CollectionItem_insert" AFTER INSERT ON "CollectionItem"
FOR EACH ROW
BEGIN
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    VALUES ('CollectionItem', NEW."id", (SELECT "userId" FROM "Collection" WHERE "id" = NEW."collectionId"), 'upsert', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER));
END;

CREATE TRIGGER "sync_CollectionItem_update" AFTER UPDATE ON "CollectionItem"
FOR EACH ROW
BEGIN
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
    VALUES ('CollectionItem', OLD."id", (SELECT "userId" FROM "Collection" WHERE "id" = OLD."collectionId"), 'delete', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER), COALESCE(CASE WHEN typeof(OLD."createdAt") = 'integer' THEN OLD."createdAt" ELSE CAST(ROUND((julianday(OLD."createdAt") - 2440587.5) * 86400000.0) AS INTEGER) END, 0)));
END;

CREATE TRIGGER "sync_ActivitySession_insert" AFTER INSERT ON "ActivitySession"
FOR EACH ROW
WHEN NEW."status" NOT IN ('active', 'paused')
BEGIN
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    VALUES ('ActivitySession', NEW."id", NEW."userId", 'upsert', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER));
END;

CREATE TRIGGER "sync_ActivitySession_update" AFTER UPDATE ON "ActivitySession"
FOR EACH ROW
WHEN NEW."status" NOT IN ('active', 'paused')
BEGIN
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    SELECT 'ActivitySession', OLD."id", OLD."userId", 'delete', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER)
    WHERE OLD."id" <> NEW."id";
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    VALUES ('ActivitySession', NEW."id", NEW."userId", 'upsert', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER));
END;

CREATE TRIGGER "sync_ActivitySession_delete" AFTER DELETE ON "ActivitySession"
FOR EACH ROW
BEGIN
    INSERT INTO "SyncChange" ("entity", "entityId", "userId", "op", "origin", "changedAt")
    VALUES ('ActivitySession', OLD."id", OLD."userId", 'delete', (SELECT "value" FROM "SyncState" WHERE "key" = 'applying'), MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000.0) AS INTEGER), COALESCE(CASE WHEN typeof(OLD."updatedAt") = 'integer' THEN OLD."updatedAt" ELSE CAST(ROUND((julianday(OLD."updatedAt") - 2440587.5) * 86400000.0) AS INTEGER) END, 0)));
END;

-- ActivityEvent stays immutable. The one exception: while sync merges two
-- copies of the same title (SyncState "rekey" set, inside one transaction),
-- the reference columns may follow the title's new id through ON UPDATE
-- CASCADE. Every other column must be unchanged.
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
