-- CreateEnum
CREATE TYPE "DriveEntryKind" AS ENUM ('FILE', 'FOLDER');

-- AlterEnum
ALTER TYPE "UploadKind" ADD VALUE 'DRIVE_FILE';

-- AlterTable
ALTER TABLE "UploadSession" ADD COLUMN     "driveParentId" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "driveQuotaBytes" BIGINT;

-- CreateTable
CREATE TABLE "DriveEntry" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "parentId" TEXT,
    "kind" "DriveEntryKind" NOT NULL,
    "name" TEXT NOT NULL,
    "storageKey" TEXT,
    "mimeType" TEXT,
    "size" BIGINT NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DriveEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DrivePurgeJob" (
    "id" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DrivePurgeJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DriveEntry_storageKey_key" ON "DriveEntry"("storageKey");

-- CreateIndex
CREATE INDEX "DriveEntry_ownerId_parentId_kind_idx" ON "DriveEntry"("ownerId", "parentId", "kind");

-- CreateIndex
CREATE INDEX "DriveEntry_ownerId_kind_createdAt_idx" ON "DriveEntry"("ownerId", "kind", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "DrivePurgeJob_storageKey_key" ON "DrivePurgeJob"("storageKey");

-- CreateIndex
CREATE INDEX "DrivePurgeJob_attempts_createdAt_idx" ON "DrivePurgeJob"("attempts", "createdAt");

-- AddForeignKey
ALTER TABLE "DriveEntry" ADD CONSTRAINT "DriveEntry_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriveEntry" ADD CONSTRAINT "DriveEntry_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "DriveEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;
