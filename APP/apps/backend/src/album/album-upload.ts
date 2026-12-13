import { BadRequestException } from '@nestjs/common';
import { Prisma, type UploadSession } from '@prisma/client';
import { ALBUM_VIDEO_MAX_MB } from '@sekerchat/shared';
import type { StoredThumbnails } from './album-storage.service';
const ALBUM_PHOTO_MAX_BYTES = 25n * 1024n * 1024n;
const ALBUM_VIDEO_MAX_BYTES = BigInt(ALBUM_VIDEO_MAX_MB) * 1024n * 1024n;
const ALBUM_IMAGE_MIME_BY_EXTENSION = new Map([
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.png', 'image/png'],
  ['.webp', 'image/webp'],
  ['.gif', 'image/gif'],
  ['.mp4', 'video/mp4'],
]);
function resolveAlbumImageMimeType(fileName: string, claimedMime: string | undefined): string {
  const normalizedClaim = claimedMime?.trim().toLowerCase();
  const extension = fileName.toLowerCase().match(/\.[^.]+$/)?.[0];
  if (normalizedClaim) {
    if (normalizedClaim === 'video/mp4' && extension !== '.mp4') {
      throw new BadRequestException('MP4 视频文件扩展名必须为 .mp4。');
    }
    return normalizedClaim;
  }
  return (extension && ALBUM_IMAGE_MIME_BY_EXTENSION.get(extension)) ?? 'application/octet-stream';
}

export function validateAlbumUpload(dto: { fileName: string; mimeType?: string; size: number }) {
  // Album upload is open to every authenticated user; manage_album only
  // guards tag edits and deletions.
  const mimeType = resolveAlbumImageMimeType(dto.fileName, dto.mimeType);
  const isVideo = mimeType === 'video/mp4';
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4'].includes(mimeType)) {
    throw new BadRequestException('相册仅支持 JPEG、PNG、WebP、GIF 图片和 MP4 视频。');
  }
  const maxBytes = isVideo ? ALBUM_VIDEO_MAX_BYTES : ALBUM_PHOTO_MAX_BYTES;
  if (BigInt(dto.size) > maxBytes) {
    throw new BadRequestException(
      isVideo ? `相册视频大小不能超过 ${ALBUM_VIDEO_MAX_MB}MB。` : '相册照片大小不能超过 25MB。',
    );
  }
  return mimeType;
}
export async function createAlbumMedia(
  transaction: Prisma.TransactionClient,
  session: Pick<UploadSession, 'objectKey' | 'originalName' | 'mimeType' | 'size' | 'uploaderId'>,
  {
    albumSha256,
    imageDimensions,
    videoMetadata,
    albumThumbnail,
  }: {
    albumSha256: string | null;
    imageDimensions: { width: number; height: number } | null;
    videoMetadata: { width: number; height: number; durationMs: number } | null;
    albumThumbnail: StoredThumbnails | null;
  },
) {
  if (!albumSha256) throw new BadRequestException('无法计算相册图片哈希。');
  await transaction.$queryRaw(
    Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${albumSha256}, 0))::text AS "locked"`,
  );
  const duplicate = await transaction.albumPhoto.findFirst({
    where: { sha256: albumSha256, deletedAt: null },
    select: { id: true, width: true, height: true, createdAt: true },
  });
  if (duplicate) {
    return { photo: duplicate, duplicate: true };
  }
  const dimensions = imageDimensions ?? videoMetadata;
  if (!dimensions) throw new BadRequestException('相册文件缺少媒体尺寸。');
  const albumState = await transaction.albumState.upsert({
    where: { id: 1 },
    create: { id: 1, revision: 1n },
    update: { revision: { increment: 1 } },
    select: { revision: true },
  });
  const photo = await transaction.albumPhoto.create({
    data: {
      storageKey: session.objectKey,
      originalName: session.originalName,
      mimeType: session.mimeType,
      size: session.size,
      sha256: albumSha256,
      width: dimensions.width,
      height: dimensions.height,
      durationMs: videoMetadata?.durationMs ?? null,
      uploaderId: session.uploaderId,
      revision: albumState.revision,
      thumbnailStorageKey: albumThumbnail?.largeKey ?? null,
      thumbnailSize: albumThumbnail?.largeSize ?? null,
      smallThumbnailStorageKey: albumThumbnail?.smallKey ?? null,
      smallThumbnailSize: albumThumbnail?.smallSize ?? null,
    },
    select: { id: true, width: true, height: true, createdAt: true, revision: true },
  });
  if (!albumThumbnail) {
    await transaction.albumMediaJob.upsert({
      where: { photoId_kind: { photoId: photo.id, kind: 'GENERATE_THUMBNAIL' } },
      create: { photoId: photo.id, kind: 'GENERATE_THUMBNAIL', priority: 0 },
      update: {
        status: 'PENDING',
        priority: 0,
        availableAt: new Date(),
        lockedAt: null,
        completedAt: null,
        lastError: null,
      },
    });
  }
  return { photo, duplicate: false };
}
