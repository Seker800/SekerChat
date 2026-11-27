-- AlterTable
ALTER TABLE "ReminderDeviceToken" ADD COLUMN     "clientType" TEXT NOT NULL DEFAULT 'reminder';

-- CreateIndex
CREATE INDEX "ReminderDeviceToken_userId_clientType_revokedAt_idx" ON "ReminderDeviceToken"("userId", "clientType", "revokedAt");
