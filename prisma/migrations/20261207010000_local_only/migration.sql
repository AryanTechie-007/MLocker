-- Remove cloud sync triggers, journal tables, and sync connections so all data
-- stays strictly local on the user's system.

DROP TRIGGER IF EXISTS "sync_UserMedia_insert";
DROP TRIGGER IF EXISTS "sync_UserMedia_update";
DROP TRIGGER IF EXISTS "sync_UserMedia_delete";
DROP TRIGGER IF EXISTS "sync_MediaSource_insert";
DROP TRIGGER IF EXISTS "sync_MediaSource_update";
DROP TRIGGER IF EXISTS "sync_MediaSource_delete";
DROP TRIGGER IF EXISTS "sync_Collection_insert";
DROP TRIGGER IF EXISTS "sync_Collection_update";
DROP TRIGGER IF EXISTS "sync_Collection_delete";
DROP TRIGGER IF EXISTS "sync_CollectionItem_insert";
DROP TRIGGER IF EXISTS "sync_CollectionItem_update";
DROP TRIGGER IF EXISTS "sync_CollectionItem_delete";
DROP TRIGGER IF EXISTS "sync_ActivitySession_insert";
DROP TRIGGER IF EXISTS "sync_ActivitySession_update";
DROP TRIGGER IF EXISTS "sync_ActivitySession_delete";

-- Restore strict ActivityEvent immutability without the sync rekey exception.
DROP TRIGGER IF EXISTS "trg_activityevent_prevent_update";
CREATE TRIGGER "trg_activityevent_prevent_update"
BEFORE UPDATE ON "ActivityEvent"
FOR EACH ROW
BEGIN
    SELECT RAISE(ABORT, 'ActivityEvent rows are immutable and cannot be updated');
END;

DROP TABLE IF EXISTS "SyncConnection";
DROP TABLE IF EXISTS "SyncState";
DROP TABLE IF EXISTS "SyncChange";

DELETE FROM "Device" WHERE "kind" <> 'extension';
