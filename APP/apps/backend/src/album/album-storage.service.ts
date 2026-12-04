import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID } from 'node:crypto';
import { FilesService } from '../files/files.service';
import { ObjectStorageGateway } from '../files/object-storage.gateway';
import { withStoredImage, withStoredImageDigest } from '../files/stored-image-processing';
import {
  assertWithinImageDecodeBudget,
  createImageProcessor,
  ImageDecodeBudgetExceededError,
  readImageHeaderMetadata,
} from '../files/image-processing-policy';
import { PrismaService } from '../prisma/prisma.service';
import { AlbumMediaAccessService } from './album-media-access.service';
import { AlbumVideoService } from './album-video.service';

export interface GeneratedThumbnails {
  large: Buffer;
  small: Buffer;
}

export interface StoredThumbnails {
  largeKey: string;
  smallKey: string;
  largeSize: number;
  smallSize: number;
}

@Injectable()
export class AlbumStorageService {
  private readonly logger = new Logger(AlbumStorageService.name);
  private readonly apiBaseUrl: string;
  private readonly presignedCache = new Map<string, { url: string; expiresAt: number }>();
  constructor(
    config: ConfigService,
    private readonly files: FilesService,
    private readonly objects: ObjectStorageGateway,
    private readonly prisma: PrismaService,
    private readonly mediaAccess: AlbumMediaAccessService,
    @Optional() private readonly videos?: AlbumVideoService,
  ) {
    this.apiBaseUrl = config.getOrThrow<string>('API_BASE_URL');
  }
  buildStorageKey(now = new Date()) {
    const month = String(now.getUTCMonth() + 1).padStart(2, '0');
    return `album/originals/${now.getUTCFullYear()}/${month}/${randomUUID()}`;
  }
  contentUrl(id: string) {
    return new URL(`/api/album/photos/${id}/content`, this.apiBaseUrl).toString();
  }
  thumbnailUrl(id: string) {
    return new URL(`/api/album/photos/${id}/thumbnail`, this.apiBaseUrl).toString();
  }
  signedContentUrl(id: string, storageKey: string, mimeType: string) {
    return this.withTicket(this.contentUrl(id), this.mediaAccess.issue(storageKey, mimeType));
  }
  signedThumbnailUrl(id: string, storageKey: string, mimeType: string) {
    return this.withTicket(this.thumbnailUrl(id), this.mediaAccess.issue(storageKey, mimeType));
  }

  /**
   * A browser-reachable object origin lets thumbnails skip the API process.
   * Signed URLs are cached so repeated list refreshes reuse one URL per key.
   */
  async resolveThumbnailUrl(photoId: string, storageKey: string, mimeType: string) {
    if (this.objects.isPublicEndpointConfigured()) {
      const cached = this.presignedCache.get(storageKey);
      if (cached && cached.expiresAt > Date.now()) return cached.url;
      try {
        const url = await this.objects.createViewUrl(storageKey, mimeType, 600);
        this.cachePresignedUrl(storageKey, url, 8 * 60_000);
        return url;
      } catch {
        // Fall through to the authenticated proxy.
      }
    }
    return this.signedThumbnailUrl(photoId, storageKey, mimeType);
  }

  async resolvePlaybackUrl(storageKey: string, mimeType: string) {
    if (mimeType !== 'video/mp4' || !this.objects.isPublicEndpointConfigured()) return null;
    const cached = this.presignedCache.get(storageKey);
    if (cached && cached.expiresAt > Date.now()) return cached.url;
    try {
      const url = await this.objects.createViewUrl(storageKey, mimeType, 3_600);
      this.cachePresignedUrl(storageKey, url, 50 * 60_000);
      return url;
    } catch {
      return null;
    }
  }

  private cachePresignedUrl(key: string, url: string, ttlMs: number) {
    if (this.presignedCache.size >= 2_000) {
      const now = Date.now();
      for (const [entryKey, entry] of this.presignedCache) {
        if (entry.expiresAt <= now) this.presignedCache.delete(entryKey);
      }
      for (const entryKey of this.presignedCache.keys()) {
        if (this.presignedCache.size < 2_000) break;
        this.presignedCache.delete(entryKey);
      }
    }
    this.presignedCache.set(key, { url, expiresAt: Date.now() + ttlMs });
  }
  async getStreamFromTicket(ticket: string, range?: string, ifNoneMatch?: string) {
    const media = this.mediaAccess.verify(ticket);
    return media ? { media, ...(await this.objects.get(media.key, { range, ifNoneMatch })) } : null;
  }
  getStream(key: string, range?: string, ifNoneMatch?: string) {
    return this.objects.get(key, { range, ifNoneMatch });
  }
  createViewUrl(key: string, mimeType: string) {
    return this.files.createPresignedViewUrl(key, mimeType);
  }
  async computeSha256(storageKey: string) {
    const { stream } = await this.objects.get(storageKey);
    const hash = createHash('sha256');
    for await (const chunk of stream) hash.update(chunk);
    return hash.digest('hex');
  }

  /**
   * Album completion needs the checksum, the pixel size, and the thumbnails of
   * the same object. All three come from one download so photo bytes move once.
   */
  async inspectImage(storageKey: string) {
    return withStoredImageDigest(this.objects, storageKey, async (filename) => {
      const header = await readImageHeaderMetadata(filename);
      if (!header.width || !header.height) return null;
      let thumbnail: GeneratedThumbnails | null = null;
      try {
        assertWithinImageDecodeBudget(header);
        thumbnail = await this.renderImageThumbnails(filename);
      } catch (error) {
        // Thumbnail trouble must not fail the upload itself: oversized or
        // undecodable images keep the original and the grid shows a placeholder.
        if (!(error instanceof ImageDecodeBudgetExceededError)) {
          this.logger.warn(
            'album_thumbnail_generation_skipped',
            JSON.stringify({
              storageKey,
              error: error instanceof Error ? error.message : 'Unknown',
            }),
          );
        }
      }
      return { width: header.width, height: header.height, thumbnail };
    });
  }
  async hashPhotoContent(photoId: string) {
    const photo = await this.prisma.albumPhoto.findUnique({
      where: { id: photoId },
      select: { id: true, storageKey: true, sha256: true },
    });
    if (!photo || photo.sha256) return;
    const sha256 = await this.computeSha256(photo.storageKey);
    await this.prisma.albumPhoto.updateMany({
      where: { id: photo.id, sha256: null },
      data: { sha256 },
    });
  }
  async storeGeneratedThumbnails(thumbnail: {
    large: Buffer;
    small?: Buffer;
  }): Promise<StoredThumbnails> {
    const id = randomUUID();
    const largeKey = `album/thumbnails/${id}.jpg`;
    const smallKey = `album/thumbnails/${id}-small.jpg`;
    const small = thumbnail.small ?? (await this.renderSmallThumbnail(thumbnail.large));
    await Promise.all([
      this.objects.put(largeKey, thumbnail.large, 'image/jpeg'),
      this.objects.put(smallKey, small, 'image/jpeg'),
    ]);
    return {
      largeKey,
      smallKey,
      largeSize: thumbnail.large.length,
      smallSize: small.length,
    };
  }

  async deleteThumbnails(thumbnail: StoredThumbnails | null) {
    if (!thumbnail) return;
    await Promise.all([
      this.objects.delete(thumbnail.largeKey).catch(() => false),
      this.objects.delete(thumbnail.smallKey).catch(() => false),
    ]);
  }

  async generateThumbnail(photoId: string, storageKey: string, mimeType: string) {
    const thumbnail =
      mimeType === 'video/mp4'
        ? await this.generateVideoThumbnails(storageKey)
        : await this.generateImageThumbnail(storageKey);
    const largeKey = `album/thumbnails/${photoId}.jpg`;
    const smallKey = `album/thumbnails/${photoId}-small.jpg`;
    await Promise.all([
      this.objects.put(largeKey, thumbnail.large, 'image/jpeg'),
      this.objects.put(smallKey, thumbnail.small, 'image/jpeg'),
    ]);
    await this.prisma.albumPhoto.update({
      where: { id: photoId },
      data: {
        thumbnailStorageKey: largeKey,
        thumbnailSize: thumbnail.large.length,
        smallThumbnailStorageKey: smallKey,
        smallThumbnailSize: thumbnail.small.length,
      },
    });
  }

  async generateThumbnailForPhoto(photoId: string) {
    const photo = await this.prisma.albumPhoto.findUnique({
      where: { id: photoId },
      select: {
        id: true,
        storageKey: true,
        thumbnailStorageKey: true,
        mimeType: true,
        deletedAt: true,
      },
    });
    if (!photo || photo.deletedAt || photo.thumbnailStorageKey) return;
    await this.generateThumbnail(photo.id, photo.storageKey, photo.mimeType);
  }

  async purgeDeletedPhoto(photoId: string) {
    const photo = await this.prisma.albumPhoto.findUnique({
      where: { id: photoId },
      select: {
        id: true,
        storageKey: true,
        thumbnailStorageKey: true,
        smallThumbnailStorageKey: true,
        deletedAt: true,
      },
    });
    if (!photo) return;
    if (!photo.deletedAt) throw new Error('仍在使用的相册照片不能清理。');
    if (!(await this.objects.delete(photo.storageKey))) throw new Error('相册原图删除失败。');
    if (photo.thumbnailStorageKey && !(await this.objects.delete(photo.thumbnailStorageKey))) {
      throw new Error('相册缩略图删除失败。');
    }
    if (
      photo.smallThumbnailStorageKey &&
      !(await this.objects.delete(photo.smallThumbnailStorageKey))
    ) {
      throw new Error('相册小缩略图删除失败。');
    }
    await this.prisma.albumPhoto.delete({ where: { id: photo.id } });
  }

  private withTicket(rawUrl: string, ticket: string) {
    const url = new URL(rawUrl);
    url.searchParams.set('mediaTicket', ticket);
    return url.toString();
  }

  private async generateImageThumbnail(storageKey: string): Promise<GeneratedThumbnails> {
    return withStoredImage(this.objects, storageKey, async (filename) => {
      const header = await readImageHeaderMetadata(filename);
      assertWithinImageDecodeBudget(header);
      return this.renderImageThumbnails(filename);
    });
  }

  private async generateVideoThumbnails(storageKey: string): Promise<GeneratedThumbnails> {
    const poster = await this.videos!.generatePoster(storageKey);
    return { large: poster, small: await this.renderSmallThumbnail(poster) };
  }

  private async renderImageThumbnails(filename: string): Promise<GeneratedThumbnails> {
    const large = await createImageProcessor(filename)
      .rotate()
      .resize({ width: 800, height: 800, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer();
    return { large, small: await this.renderSmallThumbnail(large) };
  }

  private renderSmallThumbnail(large: Buffer): Promise<Buffer> {
    return createImageProcessor(large)
      .resize({ width: 320, height: 320, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 80 })
      .toBuffer();
  }
}
