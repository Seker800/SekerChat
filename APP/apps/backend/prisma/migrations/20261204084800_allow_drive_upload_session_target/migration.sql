-- A personal-drive upload has no group, no subscription attachment and no
-- album target. The enum value is added by the previous migration so this
-- transaction may reference it.

ALTER TABLE "UploadSession"
  DROP CONSTRAINT "UploadSession_target_check";

ALTER TABLE "UploadSession"
  ADD CONSTRAINT "UploadSession_target_check"
  CHECK (
    ("kind" IN ('CHAT_ATTACHMENT', 'ARTIFACT') AND "groupId" IS NOT NULL AND "subscriptionAttachmentId" IS NULL AND "albumPhotoId" IS NULL)
    OR
    ("kind" = 'SUBSCRIPTION_ATTACHMENT' AND "groupId" IS NULL AND "subscriptionAttachmentId" IS NOT NULL AND "albumPhotoId" IS NULL)
    OR
    ("kind" = 'ALBUM_PHOTO' AND "groupId" IS NULL AND "subscriptionAttachmentId" IS NULL)
    OR
    ("kind" = 'DRIVE_FILE' AND "groupId" IS NULL AND "subscriptionAttachmentId" IS NULL AND "albumPhotoId" IS NULL)
  );
