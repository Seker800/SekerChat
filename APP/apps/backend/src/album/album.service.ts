import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { PrismaService } from '../prisma/prisma.service';
import { PermissionService } from '../system-config/permission.service';
import { decodeAlbumCursor, encodeAlbumCursor, type AlbumCursor } from './album-cursor';
import { normalizeAlbumTag, normalizeAlbumTags } from './album-policy';
import { advanceAlbumRevision } from './album-revision';
import { AlbumStorageService } from './album-storage.service';
import { AlbumRealtimePublisher } from './album-realtime-publisher.service';

const albumPhotoListSelect = {
  id: true,
  width: true,
  height: true,
  createdAt: true,
  storageKey: true,
  thumbnailStorageKey: true,
  smallThumbnailStorageKey: true,
  mimeType: true,
  durationMs: true,
  uploaderId: true,
} satisfies Prisma.AlbumPhotoSelect;

@Injectable()
export class AlbumService {
  private readonly purgeDelayMs = 7 * 24 * 60 * 60 * 1000;
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionService,
    private readonly storage: AlbumStorageService,
    @Optional() private readonly realtime?: AlbumRealtimePublisher,
  ) {}

  async getUpdateStatus(actor: AuthenticatedUser) {
    const [state, readState] = await Promise.all([
      this.prisma.albumState.findUnique({ where: { id: 1 }, select: { revision: true } }),
      this.prisma.albumReadState.findUnique({
        where: { userId: actor.sub },
        select: { seenRevision: true },
      }),
    ]);
    const currentRevision = state?.revision ?? 0n;
    const revision = currentRevision.toString();
    if (!readState) {
      // Baseline at the current revision: a brand-new account starts caught up
      // instead of walking the album to find pre-registration photos.
      await this.prisma.albumReadState.upsert({
        where: { userId: actor.sub },
        create: { userId: actor.sub, seenRevision: currentRevision },
        update: {},
      });
      return { hasUpdates: false, revision };
    }
    if (readState.seenRevision >= currentRevision) return { hasUpdates: false, revision };
    const unseenPhoto = await this.prisma.albumPhoto.findFirst({
      where: {
        deletedAt: null,
        uploaderId: { not: actor.sub },
        revision: { gt: readState.seenRevision },
      },
      select: { id: true },
    });
    return { hasUpdates: Boolean(unseenPhoto), revision };
  }

  async markViewed(actor: AuthenticatedUser) {
    await this.prisma.$executeRaw`
      INSERT INTO "AlbumReadState" ("userId", "seenRevision", "createdAt", "updatedAt")
      VALUES (
        ${actor.sub},
        COALESCE((SELECT "revision" FROM "AlbumState" WHERE "id" = 1), 0),
        CURRENT_TIMESTAMP,
        CURRENT_TIMESTAMP
      )
      ON CONFLICT ("userId") DO UPDATE
      SET "seenRevision" = GREATEST(
        "AlbumReadState"."seenRevision",
        EXCLUDED."seenRevision"
      ),
      "updatedAt" = CURRENT_TIMESTAMP
    `;
    return { hasUpdates: false };
  }

  async listPhotos(options: { cursor?: string; limit?: number; tag?: string }) {
    const limit = Math.min(50, Math.max(1, options.limit ?? 30));
    const cursor = options.cursor ? decodeAlbumCursor(options.cursor) : null;
    const tag = options.tag?.trim() ? normalizeAlbumTag(options.tag) : null;
    if (tag) return this.listPhotosByTag(limit, cursor, tag.normalizedName);
    const where: Prisma.AlbumPhotoWhereInput = {
      deletedAt: null,
      ...(cursor
        ? {
            OR: [
              { createdAt: { lt: cursor.createdAt } },
              { createdAt: cursor.createdAt, id: { lt: cursor.id } },
            ],
          }
        : {}),
    };
    const rows = await this.prisma.albumPhoto.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      select: albumPhotoListSelect,
    });
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    return {
      items: await Promise.all(page.map((photo) => this.serializePhoto(photo))),
      nextCursor: hasMore && page.length ? encodeAlbumCursor(page.at(-1)!) : null,
    };
  }

  /**
   * Ordering comes from AlbumPhotoTag's denormalized photoCreatedAt so a tag
   * page stays a keyset scan even when the tag is rare in a large album.
   */
  private async listPhotosByTag(limit: number, cursor: AlbumCursor | null, normalizedName: string) {
    const tag = await this.prisma.albumTag.findUnique({
      where: { normalizedName },
      select: { id: true },
    });
    if (!tag) return { items: [], nextCursor: null };
    const relations = await this.prisma.albumPhotoTag.findMany({
      where: {
        tagId: tag.id,
        photo: { deletedAt: null },
        ...(cursor
          ? {
              OR: [
                { photoCreatedAt: { lt: cursor.createdAt } },
                { photoCreatedAt: cursor.createdAt, photoId: { lt: cursor.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ photoCreatedAt: 'desc' }, { photoId: 'desc' }],
      take: limit + 1,
      select: { photoId: true, photoCreatedAt: true },
    });
    const hasMore = relations.length > limit;
    const page = relations.slice(0, limit);
    if (!page.length) return { items: [], nextCursor: null };
    const photos = await this.prisma.albumPhoto.findMany({
      where: { id: { in: page.map((relation) => relation.photoId) }, deletedAt: null },
      select: albumPhotoListSelect,
    });
    const byId = new Map(photos.map((photo) => [photo.id, photo]));
    const items = (
      await Promise.all(
        page.map(async (relation) => {
          const photo = byId.get(relation.photoId);
          return photo ? this.serializePhoto(photo) : null;
        }),
      )
    ).filter((item): item is NonNullable<typeof item> => item !== null);
    const last = page.at(-1)!;
    return {
      items,
      nextCursor: hasMore
        ? encodeAlbumCursor({ createdAt: last.photoCreatedAt, id: last.photoId })
        : null,
    };
  }

  async listTags() {
    const rows = await this.prisma.albumTag.findMany({
      where: { photoCount: { gt: 0 } },
      orderBy: { normalizedName: 'asc' },
      take: 1_000,
      select: {
        id: true,
        name: true,
        normalizedName: true,
        photoCount: true,
      },
    });
    return rows.map((tag) => ({
      id: tag.id,
      name: tag.name,
      normalizedName: tag.normalizedName,
      photoCount: tag.photoCount,
    }));
  }

  async updateTags(actor: AuthenticatedUser, photoId: string, values: string[]) {
    await this.permissions.assertPermission(actor.role, 'manage_album');
    const names = normalizeAlbumTags(values);
    const result = await this.prisma.$transaction(async (tx) => {
      const photo = await tx.albumPhoto.findFirst({
        where: { id: photoId, deletedAt: null },
        select: { id: true, createdAt: true },
      });
      if (!photo) throw new NotFoundException('相册照片不存在。');
      const normalized = names.map((name) => ({
        name,
        normalizedName: normalizeAlbumTag(name).normalizedName,
      }));
      const existing = await tx.albumTag.findMany({
        where: { normalizedName: { in: normalized.map((tag) => tag.normalizedName) } },
        select: { id: true, name: true, normalizedName: true },
      });
      const existingNames = new Set(existing.map((tag) => tag.normalizedName));
      const missing = normalized.filter((tag) => !existingNames.has(tag.normalizedName));
      if (missing.length) {
        await tx.albumTag.createMany({ data: missing, skipDuplicates: true });
      }
      const tags = await tx.albumTag.findMany({
        where: { normalizedName: { in: normalized.map((tag) => tag.normalizedName) } },
        select: { id: true, name: true, normalizedName: true },
      });
      await tx.albumPhotoTag.deleteMany({ where: { photoId } });
      if (tags.length)
        await tx.albumPhotoTag.createMany({
          data: tags.map((tag) => ({ photoId, tagId: tag.id, photoCreatedAt: photo.createdAt })),
        });
      const revision = await advanceAlbumRevision(tx);
      return { photoId, tags, revision: revision.revision };
    });
    this.realtime?.publishRevision(result.revision, 'content');
    return { photoId: result.photoId, tags: result.tags };
  }

  async getManagePhoto(actor: AuthenticatedUser, photoId: string) {
    await this.permissions.assertPermission(actor.role, 'manage_album');
    const photo = await this.getReadablePhoto(photoId);
    return {
      photoId: photo.id,
      tags: photo.tags.map(({ tag }) => ({
        id: tag.id,
        name: tag.name,
        normalizedName: tag.normalizedName,
      })),
    };
  }

  async softDelete(actor: AuthenticatedUser, photoId: string) {
    const result = await this.prisma.$transaction(async (transaction) => {
      const photo = await transaction.albumPhoto.findFirst({
        where: { id: photoId, deletedAt: null },
        select: { id: true, uploaderId: true },
      });
      if (photo && photo.uploaderId !== actor.sub) {
        await this.permissions.assertPermission(actor.role, 'manage_album');
      }
      const deletedAt = new Date();
      const update = await transaction.albumPhoto.updateMany({
        where: { id: photoId, deletedAt: null },
        data: { deletedAt, deletedById: actor.sub },
      });
      let revision: bigint | null = null;
      if (update.count > 0) {
        await this.schedulePhotoPurge(transaction, photoId, deletedAt);
        revision = (await advanceAlbumRevision(transaction)).revision;
      }
      return { update, revision };
    });
    if (result.revision !== null) this.realtime?.publishRevision(result.revision, 'content');
    return { photoId, deleted: result.update.count > 0 };
  }

  async softDeleteMany(actor: AuthenticatedUser, photoIds: string[]) {
    const canManage = await this.permissions.hasPermission(actor.role, 'manage_album');
    const uniquePhotoIds = [...new Set(photoIds)];
    const result = await this.prisma.$transaction(async (transaction) => {
      const activePhotos = await transaction.albumPhoto.findMany({
        where: { id: { in: uniquePhotoIds }, deletedAt: null },
        select: { id: true, uploaderId: true },
      });
      if (!activePhotos.length) return { count: 0, revision: null as bigint | null };
      const activeIds = activePhotos
        .filter((photo) => canManage || photo.uploaderId === actor.sub)
        .map((photo) => photo.id);
      if (!activeIds.length) throw new ForbiddenException('只能删除自己上传的照片。');
      const deletedAt = new Date();
      const update = await transaction.albumPhoto.updateMany({
        where: { id: { in: activeIds }, deletedAt: null },
        data: { deletedAt, deletedById: actor.sub },
      });
      const revision =
        update.count > 0 ? (await advanceAlbumRevision(transaction)).revision : null;
      await transaction.albumMediaJob.createMany({
        data: activeIds.map((id) => ({
          photoId: id,
          kind: 'PURGE_PHOTO',
          priority: 1,
          availableAt: new Date(deletedAt.getTime() + this.purgeDelayMs),
        })),
        skipDuplicates: true,
      });
      return { count: update.count, revision };
    });
    if (result.revision !== null) this.realtime?.publishRevision(result.revision, 'content');
    return { requestedCount: uniquePhotoIds.length, deletedCount: result.count };
  }

  async getReadablePhoto(photoId: string) {
    const photo = await this.prisma.albumPhoto.findFirst({
      where: { id: photoId, deletedAt: null },
      include: { tags: { include: { tag: true } } },
    });
    if (!photo) throw new NotFoundException('相册照片不存在。');
    return photo;
  }

  /** Streaming and URL paths never need the tag joins; only manage endpoints do. */
  private async getReadablePhotoRecord(photoId: string) {
    const photo = await this.prisma.albumPhoto.findFirst({
      where: { id: photoId, deletedAt: null },
    });
    if (!photo) throw new NotFoundException('相册照片不存在。');
    return photo;
  }

  async getContent(photoId: string, range?: string) {
    const photo = await this.getReadablePhotoRecord(photoId);
    return { photo, ...(await this.storage.getStream(photo.storageKey, range)) };
  }
  async getThumbnail(photoId: string, ifNoneMatch?: string, mediaTicket?: string) {
    if (mediaTicket) {
      try {
        const result = await this.storage.getStreamFromTicket(mediaTicket, undefined, ifNoneMatch);
        if (result) {
          return {
            photo: {
              mimeType: result.media.mimeType,
              thumbnailStorageKey: result.media.mimeType === 'image/jpeg' ? result.media.key : null,
            },
            ...result,
          };
        }
      } catch (error) {
        const objectError = error as Error & { $metadata?: { httpStatusCode?: number } };
        if (objectError.$metadata?.httpStatusCode === 304) {
          return {
            photo: { mimeType: 'image/jpeg', thumbnailStorageKey: 'signed' },
            notModified: true as const,
            etag: ifNoneMatch,
          };
        }
        if (!(error instanceof NotFoundException)) throw error;
      }
    }
    const photo = await this.getReadablePhotoRecord(photoId);
    try {
      return {
        photo,
        ...(await this.storage.getStream(
          photo.thumbnailStorageKey ?? photo.storageKey,
          undefined,
          ifNoneMatch,
        )),
      };
    } catch (error) {
      const objectError = error as Error & {
        name?: string;
        $metadata?: { httpStatusCode?: number };
      };
      if (objectError.$metadata?.httpStatusCode === 304) {
        return { photo, notModified: true as const, etag: ifNoneMatch };
      }
      if (objectError.name === 'NoSuchKey' || objectError.$metadata?.httpStatusCode === 404) {
        throw new NotFoundException('相册照片内容不存在。');
      }
      throw new ServiceUnavailableException('对象存储不可用，请稍后重试。');
    }
  }
  async getViewUrl(photoId: string) {
    const photo = await this.getReadablePhotoRecord(photoId);
    const url = await this.storage.createViewUrl(photo.storageKey, photo.mimeType);
    return {
      url,
      mimeType: photo.mimeType,
      size: Number(photo.size),
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    };
  }
  async serializePhoto(photo: {
    id: string;
    width: number;
    height: number;
    createdAt: Date;
    storageKey: string;
    thumbnailStorageKey: string | null;
    smallThumbnailStorageKey: string | null;
    mimeType: string;
    durationMs: number | null;
    uploaderId: string;
  }) {
    const isVideo = photo.mimeType === 'video/mp4';
    const [thumbnailUrl, smallThumbnailUrl, playbackUrl] = await Promise.all([
      photo.thumbnailStorageKey
        ? this.storage.resolveThumbnailUrl(photo.id, photo.thumbnailStorageKey, 'image/jpeg')
        : Promise.resolve(null),
      photo.smallThumbnailStorageKey
        ? this.storage.resolveThumbnailUrl(photo.id, photo.smallThumbnailStorageKey, 'image/jpeg')
        : Promise.resolve(null),
      this.storage.resolvePlaybackUrl(photo.storageKey, photo.mimeType),
    ]);
    return {
      id: photo.id,
      mediaType: isVideo ? 'video' : 'image',
      mimeType: photo.mimeType,
      durationMs: photo.durationMs,
      width: photo.width,
      height: photo.height,
      createdAt: photo.createdAt,
      uploaderId: photo.uploaderId,
      contentUrl: this.storage.contentUrl(photo.id),
      thumbnailUrl,
      smallThumbnailUrl,
      playbackUrl,
    };
  }

  private schedulePhotoPurge(
    transaction: Prisma.TransactionClient,
    photoId: string,
    deletedAt: Date,
  ) {
    return transaction.albumMediaJob.upsert({
      where: { photoId_kind: { photoId, kind: 'PURGE_PHOTO' } },
      create: {
        photoId,
        kind: 'PURGE_PHOTO',
        priority: 1,
        availableAt: new Date(deletedAt.getTime() + this.purgeDelayMs),
      },
      update: {
        status: 'PENDING',
        priority: 1,
        availableAt: new Date(deletedAt.getTime() + this.purgeDelayMs),
        lockedAt: null,
        completedAt: null,
        lastError: null,
      },
    });
  }
}
