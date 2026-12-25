-- Schema v10: Date-stamped progress history log (episodes, chapters, hours, and status transitions).

-- CreateTable ProgressLog
CREATE TABLE "ProgressLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "userMediaId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "previousValue" TEXT,
    "newValue" TEXT,
    "note" TEXT,
    "recordedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProgressLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ProgressLog_userMediaId_userId_fkey" FOREIGN KEY ("userMediaId", "userId") REFERENCES "UserMedia" ("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "ProgressLog_userId_userMediaId_recordedAt_idx" ON "ProgressLog"("userId", "userMediaId", "recordedAt");
CREATE INDEX "ProgressLog_userId_recordedAt_idx" ON "ProgressLog"("userId", "recordedAt");
