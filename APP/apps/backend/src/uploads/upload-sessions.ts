import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { UploadSessionStatus } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { uploadSessionSelect, type UploadSessionRecord } from './upload-session.types';

// Part uploads and aborts never need completion JSON, filenames or failure details.
const multipartIdentity = {
  id: true,
  uploaderId: true,
  status: true,
  objectKey: true,
  multipartUploadId: true,
} as const;

function requireOwner<T extends { uploaderId: string }>(session: T | null, userId: string): T {
  if (!session) throw new NotFoundException('上传会话不存在。');
  if (session.uploaderId !== userId) throw new ForbiddenException('上传会话无权访问。');
  return session;
}

export class UploadSessions {
  constructor(private readonly prismaService: Pick<PrismaService, 'uploadSession'>) {}

  async getAbortSessionOrThrow(sessionId: string, userId: string) {
    const session = await this.prismaService.uploadSession.findUnique({
      where: { id: sessionId },
      select: { ...multipartIdentity, subscriptionAttachmentId: true },
    });
    return requireOwner(session, userId);
  }

  async getActiveSessionOrThrow(sessionId: string, userId: string) {
    const record = await this.prismaService.uploadSession.findUnique({
      where: { id: sessionId },
      select: { ...multipartIdentity, size: true },
    });
    const session = requireOwner(record, userId);
    if (session.status !== UploadSessionStatus.INITIATED) {
      throw new BadRequestException('上传会话已结束。');
    }

    return session;
  }

  async getCompletableSessionOrThrow(
    sessionId: string,
    userId: string,
  ): Promise<UploadSessionRecord> {
    const session = await this.getSessionOrThrow(sessionId, userId);
    if (
      session.status !== UploadSessionStatus.INITIATED &&
      session.status !== UploadSessionStatus.ASSEMBLED &&
      session.status !== UploadSessionStatus.FAILED &&
      session.status !== UploadSessionStatus.COMPLETED
    ) {
      throw new BadRequestException('上传会话已结束。');
    }
    return session;
  }

  async getSessionOrThrow(sessionId: string, userId: string): Promise<UploadSessionRecord> {
    const session = await this.prismaService.uploadSession.findUnique({
      where: { id: sessionId },
      select: uploadSessionSelect,
    });

    return requireOwner(session, userId);
  }
}
