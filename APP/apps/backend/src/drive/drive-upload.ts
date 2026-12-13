import type { Prisma, UploadSession } from '@prisma/client';
import type { DriveService } from './drive.service';
import { BadRequestException } from '@nestjs/common';
import { MAX_DRIVE_FILE_MB } from '@sekerchat/shared';
import { normalizeDriveEntryName } from './drive-name';

export function validateDriveUpload(originalName: string, sizeBigInt: bigint) {
  const maxBytes = BigInt(MAX_DRIVE_FILE_MB) * 1024n * 1024n;
  if (sizeBigInt > maxBytes) {
    throw new BadRequestException(`单个文件不能超过 ${MAX_DRIVE_FILE_MB / 1024}GB。`);
  }

  // The drive stores a display name, not a path. Reject names that could
  // never be finalized before the client uploads any bytes.
  if (!normalizeDriveEntryName(originalName)) {
    throw new BadRequestException(
      '文件名不能为空、不能超过 120 个字符，也不能包含斜杠等特殊字符。',
    );
  }
}

export async function createDriveUpload(
  drive: Pick<DriveService, 'createEntryFromUpload'>,
  transaction: Prisma.TransactionClient,
  session: Pick<
    UploadSession,
    'uploaderId' | 'driveParentId' | 'originalName' | 'objectKey' | 'mimeType' | 'size'
  >,
) {
  const { id, name, mimeType, size, createdAt } = await drive.createEntryFromUpload(transaction, {
    ownerId: session.uploaderId,
    parentId: session.driveParentId ?? null,
    name: session.originalName,
    storageKey: session.objectKey,
    mimeType: session.mimeType,
    size: session.size,
  });
  return { id, name, mimeType, size, createdAt };
}
