-- Schema v11: MLocker v4.0 Title-Unit-Event architecture (MediaProviderRef, MediaUnit, MediaEvent)
-- Preserves cached counters on UserMedia and keeps existing ActivityEvent pulse audit table untouched.

-- AlterTable UserMedia (cached repeat count & last activity timestamp)
ALTER TABLE "UserMedia" ADD COLUMN "repeatCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "UserMedia" ADD COLUMN "lastActivityAt" DATETIME;

-- CreateTable MediaProviderRef
CREATE TABLE "MediaProviderRef" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "userMediaId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "url" TEXT,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MediaProviderRef_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MediaProviderRef_userMediaId_userId_fkey" FOREIGN KEY ("userMediaId", "userId") REFERENCES "UserMedia" ("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MediaProviderRef_userId_provider_externalId_key" ON "MediaProviderRef"("userId", "provider", "externalId");
CREATE INDEX "MediaProviderRef_userId_userMediaId_idx" ON "MediaProviderRef"("userId", "userMediaId");

-- CreateTable MediaUnit
CREATE TABLE "MediaUnit" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "userMediaId" TEXT NOT NULL,
    "unitKey" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "parentUnitId" TEXT,
    "name" TEXT,
    "releaseDate" DATETIME,
    "durationMinutes" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "deletedAt" DATETIME,
    CONSTRAINT "MediaUnit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MediaUnit_userMediaId_userId_fkey" FOREIGN KEY ("userMediaId", "userId") REFERENCES "UserMedia" ("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MediaUnit_parentUnitId_fkey" FOREIGN KEY ("parentUnitId") REFERENCES "MediaUnit" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MediaUnit_userMediaId_unitKey_key" ON "MediaUnit"("userMediaId", "unitKey");
CREATE INDEX "MediaUnit_userId_userMediaId_kind_number_idx" ON "MediaUnit"("userId", "userMediaId", "kind", "number");

-- CreateTable MediaEvent
CREATE TABLE "MediaEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "userMediaId" TEXT NOT NULL,
    "unitId" TEXT,
    "type" TEXT NOT NULL,
    "cycle" INTEGER NOT NULL DEFAULT 1,
    "rating" REAL,
    "progressValue" REAL,
    "note" TEXT,
    "occurredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "originDeviceId" TEXT NOT NULL DEFAULT 'local',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" DATETIME,
    CONSTRAINT "MediaEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MediaEvent_userMediaId_userId_fkey" FOREIGN KEY ("userMediaId", "userId") REFERENCES "UserMedia" ("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MediaEvent_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "MediaUnit" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "MediaEvent_userId_userMediaId_occurredAt_idx" ON "MediaEvent"("userId", "userMediaId", "occurredAt");
CREATE INDEX "MediaEvent_userId_occurredAt_idx" ON "MediaEvent"("userId", "occurredAt");
CREATE INDEX "MediaEvent_unitId_idx" ON "MediaEvent"("unitId");
