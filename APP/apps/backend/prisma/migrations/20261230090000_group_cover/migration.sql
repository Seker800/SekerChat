-- AlterTable
ALTER TABLE "Group" ADD COLUMN     "coverMessageId" TEXT;

-- CreateIndex
CREATE INDEX "Group_coverMessageId_idx" ON "Group"("coverMessageId");

-- AddForeignKey
ALTER TABLE "Group" ADD CONSTRAINT "Group_coverMessageId_fkey" FOREIGN KEY ("coverMessageId") REFERENCES "Message"("id") ON DELETE SET NULL ON UPDATE CASCADE;

