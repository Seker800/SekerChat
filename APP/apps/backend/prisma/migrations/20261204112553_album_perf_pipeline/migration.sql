-- DropIndex
DROP INDEX "AlbumMediaJob_status_availableAt_idx";

-- DropIndex
DROP INDEX "AlbumPhotoTag_tagId_photoId_idx";

-- AlterTable
ALTER TABLE "AlbumMediaJob" ADD COLUMN     "priority" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "AlbumPhoto" ADD COLUMN     "smallThumbnailSize" INTEGER,
ADD COLUMN     "smallThumbnailStorageKey" TEXT;

-- AlterTable
ALTER TABLE "AlbumPhotoTag" ADD COLUMN     "photoCreatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Backfill tag ordering from the photo row.
UPDATE "AlbumPhotoTag" AS relation
SET "photoCreatedAt" = photo."createdAt"
FROM "AlbumPhoto" AS photo
WHERE photo."id" = relation."photoId";

-- Backfill queue priority from the job kind.
UPDATE "AlbumMediaJob"
SET "priority" = CASE "kind"
  WHEN 'GENERATE_THUMBNAIL' THEN 0
  WHEN 'PURGE_PHOTO' THEN 1
  ELSE 2
END;

-- CreateIndex
CREATE INDEX "AlbumMediaJob_status_priority_availableAt_idx" ON "AlbumMediaJob"("status", "priority", "availableAt");

-- CreateIndex
CREATE INDEX "AlbumPhoto_deletedById_idx" ON "AlbumPhoto"("deletedById");

-- CreateIndex
CREATE INDEX "AlbumPhotoTag_tagId_photoCreatedAt_photoId_idx" ON "AlbumPhotoTag"("tagId", "photoCreatedAt", "photoId");

-- CreateIndex
CREATE INDEX "UploadSession_albumPhotoId_idx" ON "UploadSession"("albumPhotoId");
