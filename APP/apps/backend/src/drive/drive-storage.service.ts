import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { sanitizeObjectKeySegment } from '../files/object-key';
import { PrismaService } from '../prisma/prisma.service';

/** Personal objects live outside every group prefix. */
const DRIVE_OBJECT_ROOT = 'users';

@Injectable()
export class DriveStorageService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * `users/<owner>/<uuid>-<name>`: the UUID keeps keys unguessable and the
   * readable tail keeps MinIO browsing debuggable. The name is display-only.
   */
  buildStorageKey(ownerId: string, originalName: string): string {
    const safeName = sanitizeObjectKeySegment(originalName).slice(0, 120) || 'file';
    return `${DRIVE_OBJECT_ROOT}/${ownerId}/${randomUUID()}-${safeName}`;
  }

  /**
   * The row is deleted in the same transaction, so the object may only be
   * removed afterwards. A failed delete stays in the queue for retry instead
   * of leaking silently.
   */
  async enqueuePurge(
    storageKeys: readonly string[],
    transaction?: Prisma.TransactionClient,
  ): Promise<void> {
    const unique = [...new Set(storageKeys.filter((key): key is string => Boolean(key)))];
    if (unique.length === 0) return;
    const data = unique.map((storageKey) => ({ storageKey }));
    if (transaction) {
      await transaction.drivePurgeJob.createMany({ data, skipDuplicates: true });
      return;
    }
    await this.prisma.drivePurgeJob.createMany({ data, skipDuplicates: true });
  }
}
