import { BadRequestException, Logger } from '@nestjs/common';
import type { Buffer } from 'node:buffer';
import type { AlbumStorageService, StoredThumbnails } from './album-storage.service';
import type { AlbumVideoService } from './album-video.service';

export class AlbumUploadInspection {
  private readonly logger = new Logger(AlbumUploadInspection.name);
  constructor(
    private readonly albumStorageService: Pick<
      AlbumStorageService,
      'inspectImage' | 'storeGeneratedThumbnails' | 'deleteThumbnails'
    >,
    private readonly videos: Pick<AlbumVideoService, 'inspectAndHash'>,
  ) {}

  async inspect(objectKey: string, mimeType: string) {
    if (mimeType === 'video/mp4') {
      const { width, height, durationMs, sha256, poster } =
        await this.videos.inspectAndHash(objectKey);
      return {
        albumSha256: sha256,
        videoMetadata: { width, height, durationMs },
        imageDimensions: null,
        albumThumbnail: poster ? await this.store({ large: poster }) : null,
      };
    }
    // Transport errors remain retryable. Only a decoded header with no dimensions is terminal.
    const { value, sha256 } = await this.albumStorageService.inspectImage(objectKey);
    if (!value) throw new BadRequestException('无法读取相册图片尺寸。');
    return {
      albumSha256: sha256,
      imageDimensions: { width: value.width, height: value.height },
      videoMetadata: null,
      albumThumbnail: value.thumbnail ? await this.store(value.thumbnail) : null,
    };
  }

  async discard(sessionId: string, thumbnail: StoredThumbnails | null) {
    if (!thumbnail) return;
    try {
      await this.albumStorageService.deleteThumbnails(thumbnail);
    } catch {
      this.logger.warn('album_thumbnail_cleanup_failed', JSON.stringify({ sessionId }));
    }
  }

  private async store(thumbnail: {
    large: Buffer;
    small?: Buffer;
  }): Promise<StoredThumbnails | null> {
    try {
      return await this.albumStorageService.storeGeneratedThumbnails(thumbnail);
    } catch (error) {
      this.logger.warn(
        'album_thumbnail_store_failed',
        JSON.stringify({ error: error instanceof Error ? error.name : 'Unknown' }),
      );
      return null;
    }
  }
}
