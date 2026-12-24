-- Schema v9: Add optional unique username alongside email for login & registration.

-- AlterTable User
ALTER TABLE "User" ADD COLUMN "username" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");
