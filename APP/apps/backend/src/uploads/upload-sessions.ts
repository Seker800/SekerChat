import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { UploadSessionStatus } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { uploadSessionSelect, type UploadSessionRecord } from './upload-session.types';

export class UploadSessions {
  constructor(private readonly prismaService: Pick<PrismaService, 'uploadSession'>) {}
  async getActiveSessionOrThrow(sessionId: string, userId: string): Promise<UploadSessionRecord> {
    const session = await this.getSessionOrThrow(sessionId, userId);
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

    if (!session) {
      throw new NotFoundException('上传会话不存在。');
    }
    if (session.uploaderId !== userId) {
      throw new ForbiddenException('上传会话无权访问。');
    }
    return session;
  }
}
