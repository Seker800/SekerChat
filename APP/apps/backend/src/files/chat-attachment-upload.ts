import { BadRequestException } from '@nestjs/common';
import { Prisma, type UploadSession } from '@prisma/client';
import { previewJobForImage } from './file-preview-state';

export function createChatAttachment(
  transaction: Prisma.TransactionClient,
  session: Pick<
    UploadSession,
    'groupId' | 'uploaderId' | 'objectKey' | 'originalName' | 'mimeType' | 'size'
  >,
  imageDimensions: { width: number; height: number } | null,
) {
  if (!session.groupId) throw new BadRequestException('聊天附件缺少群组。');
  return transaction.fileObject.create({
    data: {
      groupId: session.groupId,
      uploaderId: session.uploaderId,
      storageKey: session.objectKey,
      originalName: session.originalName,
      mimeType: session.mimeType,
      size: session.size,
      previewJob: previewJobForImage(session.mimeType),
      imageWidth: imageDimensions?.width ?? null,
      imageHeight: imageDimensions?.height ?? null,
    },
    select: {
      id: true,
      groupId: true,
      originalName: true,
      mimeType: true,
      size: true,
      createdAt: true,
      uploaderId: true,
      thumbnailStorageKey: true,
      imageWidth: true,
      imageHeight: true,
    },
  });
}
