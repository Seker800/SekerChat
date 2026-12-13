import { BadRequestException } from '@nestjs/common';
import type { FilesService } from '../files/files.service';

/**
 * Lightweight MIME validation for assembled S3 objects.
 * Reads only the first 512 bytes via a ranged S3 get, checks magic bytes,
 * and rejects dangerous mismatches (e.g. HTML/JS disguised as images).
 * Best-effort — when magic bytes can't determine the type, the object is allowed.
 */
export async function validateObjectMime(
  files: Pick<FilesService, 'getStreamFromS3'>,
  objectKey: string,
  claimedMime: string,
): Promise<void> {
  const { stream } = await files.getStreamFromS3(objectKey, 'bytes=0-511');
  const chunks: Buffer[] = [];
  let remaining = 512;
  try {
    for await (const chunk of stream) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      chunks.push(bytes.subarray(0, remaining));
      remaining -= bytes.length;
      if (remaining <= 0) break;
    }
  } finally {
    // A live HTTP response may outlast an early iterator return.
    if (!stream.destroyed && !stream.readableEnded) stream.destroy();
  }
  if (remaining === 512) throw new Error('Empty object header');
  const head = Buffer.concat(chunks);

  const detected = detectMimeFromHead(head);
  if (!detected) return;
  if (claimedMime === detected) return;
  if (claimedMime === 'video/mp4') {
    throw new BadRequestException('文件内容不是有效的 MP4 视频。');
  }
  // Same broad category is acceptable (e.g. image/png claimed, image/webp detected)
  if (claimedMime.startsWith('image/') && detected.startsWith('image/')) return;

  if (
    claimedMime.startsWith('image/') &&
    (detected === 'text/html' ||
      detected === 'text/javascript' ||
      detected === 'application/javascript')
  ) {
    throw new BadRequestException('文件内容与类型不匹配，请检查文件。');
  }
}

function detectMimeFromHead(buffer: Buffer): string | null {
  if (buffer.length < 4) return null;

  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47)
    return 'image/png';
  if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x38)
    return 'image/gif';
  if (buffer[0] === 0x52 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x46)
    return 'image/webp';
  if (
    buffer.length >= 12 &&
    buffer[4] === 0x66 &&
    buffer[5] === 0x74 &&
    buffer[6] === 0x79 &&
    buffer[7] === 0x70
  )
    return 'video/mp4';
  if (buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46)
    return 'application/pdf';
  if (buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04)
    return 'application/zip';

  const head = buffer.slice(0, 256).toString('utf8').toLowerCase();
  if (head.includes('<!doctype html') || head.includes('<html')) return 'text/html';
  if (head.includes('<script') || head.includes('function(') || head.includes('var '))
    return 'text/javascript';

  return null;
}
