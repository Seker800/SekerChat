import { BadRequestException } from '@nestjs/common';
import { Prisma, type UploadSession } from '@prisma/client';
import { SubscriptionAttachmentStatus } from '@prisma/client';
export function completeSubscriptionAttachment(
  transaction: Prisma.TransactionClient,
  session: Pick<UploadSession, 'subscriptionAttachmentId'>,
  subscriptionSha256: string | null,
) {
  if (!session.subscriptionAttachmentId || !subscriptionSha256) {
    throw new BadRequestException('文章附件上传会话不完整。');
  }
  return transaction.subscriptionAttachment.update({
    where: { id: session.subscriptionAttachmentId },
    data: {
      status: SubscriptionAttachmentStatus.READY,
      sha256: subscriptionSha256,
    },
    select: {
      id: true,
      postId: true,
      uploaderId: true,
      originalName: true,
      mimeType: true,
      size: true,
      sha256: true,
      downloadCount: true,
      usage: true,
      createdAt: true,
    },
  });
}
