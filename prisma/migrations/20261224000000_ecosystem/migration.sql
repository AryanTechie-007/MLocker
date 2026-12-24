-- Schema v8: Local-only ecosystem features (journal, rating history, franchises,
-- smart collections, planned calendar entries, custom achievements, session privacy,
-- structured sub-ratings, format tags, and optional ecosystem preferences).

-- AlterTable User
ALTER TABLE "User" ADD COLUMN "ecosystemPreferences" TEXT;

-- AlterTable UserMedia
ALTER TABLE "UserMedia" ADD COLUMN "structuredRatings" TEXT;
ALTER TABLE "UserMedia" ADD COLUMN "formatTag" TEXT;

-- AlterTable ActivitySession
ALTER TABLE "ActivitySession" ADD COLUMN "isPrivate" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ActivitySession" ADD COLUMN "confidenceLevel" TEXT NOT NULL DEFAULT 'observed';

-- CreateTable RatingHistory
CREATE TABLE "RatingHistory" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "userMediaId" TEXT NOT NULL,
    "rating" REAL,
    "review" TEXT,
    "isRewatch" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "recordedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RatingHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "RatingHistory_userMediaId_userId_fkey" FOREIGN KEY ("userMediaId", "userId") REFERENCES "UserMedia" ("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "RatingHistory_userId_userMediaId_idx" ON "RatingHistory"("userId", "userMediaId");
CREATE INDEX "RatingHistory_userId_recordedAt_idx" ON "RatingHistory"("userId", "recordedAt");

-- CreateTable JournalEntry
CREATE TABLE "JournalEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "userMediaId" TEXT NOT NULL,
    "entryType" TEXT NOT NULL DEFAULT 'note',
    "unitLabel" TEXT,
    "title" TEXT,
    "body" TEXT NOT NULL,
    "isSpoiler" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "JournalEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "JournalEntry_userMediaId_userId_fkey" FOREIGN KEY ("userMediaId", "userId") REFERENCES "UserMedia" ("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "JournalEntry_userId_userMediaId_idx" ON "JournalEntry"("userId", "userMediaId");
CREATE INDEX "JournalEntry_userId_createdAt_idx" ON "JournalEntry"("userId", "createdAt");

-- CreateTable Franchise
CREATE TABLE "Franchise" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Franchise_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "Franchise_userId_idx" ON "Franchise"("userId");

-- CreateTable FranchiseEntry
CREATE TABLE "FranchiseEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "franchiseId" TEXT NOT NULL,
    "userMediaId" TEXT,
    "title" TEXT NOT NULL,
    "mediaType" TEXT NOT NULL DEFAULT 'movie',
    "relationType" TEXT NOT NULL DEFAULT 'main',
    "isCanon" BOOLEAN NOT NULL DEFAULT true,
    "chronologicalOrder" INTEGER NOT NULL DEFAULT 0,
    "releaseOrder" INTEGER NOT NULL DEFAULT 0,
    "recommendedOrder" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FranchiseEntry_franchiseId_fkey" FOREIGN KEY ("franchiseId") REFERENCES "Franchise" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "FranchiseEntry_userMediaId_fkey" FOREIGN KEY ("userMediaId") REFERENCES "UserMedia" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "FranchiseEntry_franchiseId_idx" ON "FranchiseEntry"("franchiseId");
CREATE INDEX "FranchiseEntry_userMediaId_idx" ON "FranchiseEntry"("userMediaId");

-- CreateTable SmartCollection
CREATE TABLE "SmartCollection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "filtersJson" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "SmartCollection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "SmartCollection_userId_idx" ON "SmartCollection"("userId");

-- CreateTable PlannedEntry
CREATE TABLE "PlannedEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "userMediaId" TEXT,
    "title" TEXT NOT NULL,
    "mediaType" TEXT NOT NULL DEFAULT 'movie',
    "scheduledAt" DATETIME NOT NULL,
    "label" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'session',
    "notes" TEXT,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PlannedEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PlannedEntry_userMediaId_fkey" FOREIGN KEY ("userMediaId") REFERENCES "UserMedia" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "PlannedEntry_userId_scheduledAt_idx" ON "PlannedEntry"("userId", "scheduledAt");

-- CreateTable CustomAchievement
CREATE TABLE "CustomAchievement" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "targetCount" INTEGER NOT NULL DEFAULT 1,
    "currentCount" INTEGER NOT NULL DEFAULT 0,
    "unit" TEXT NOT NULL DEFAULT 'titles',
    "unlockedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CustomAchievement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "CustomAchievement_userId_idx" ON "CustomAchievement"("userId");
