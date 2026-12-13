import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { MAX_UPLOAD_PARTS, UPLOAD_PART_SIZE_BYTES } from './upload-limits';

export function assertPartSize(size: bigint, partNumber: number, contentLength: number) {
  if (!Number.isSafeInteger(partNumber) || partNumber < 1 || partNumber > MAX_UPLOAD_PARTS) {
    throw new BadRequestException('分片序号无效。');
  }
  const remaining = Number(size) - (partNumber - 1) * UPLOAD_PART_SIZE_BYTES;
  if (remaining <= 0 || contentLength !== Math.min(remaining, UPLOAD_PART_SIZE_BYTES)) {
    throw new BadRequestException('分片大小与上传会话不符。');
  }
}

export function validatePartsCompleteness(
  parts: Array<{ partNumber: number; etag: string }>,
  expectedPartCount: number,
) {
  const sorted = [...parts].sort((a, b) => a.partNumber - b.partNumber);

  // Verify part numbers are sequential starting from 1
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i].partNumber !== i + 1) {
      throw new BadRequestException(
        `分片不连续：期望第${i + 1}个分片，收到第${sorted[i].partNumber}个。`,
      );
    }
  }

  // Verify we have all parts to cover the file
  if (sorted.length !== expectedPartCount) {
    throw new BadRequestException(
      `分片数量不足：期望${expectedPartCount}个，收到${sorted.length}个。`,
    );
  }

  // Verify every part has a non-empty ETag
  for (const part of parts) {
    if (!part.etag || part.etag.trim().length === 0) {
      throw new BadRequestException(`分片 ${part.partNumber} 缺少 ETag。`);
    }
  }
  return sorted.map(({ partNumber, etag }) => ({ PartNumber: partNumber, ETag: etag }));
}

export function parseCompletionParts(value: Prisma.JsonValue | null) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new BadRequestException('上传会话缺少可恢复的分片信息。');
  }
  return value.map((part) => {
    if (
      typeof part !== 'object' ||
      part === null ||
      Array.isArray(part) ||
      typeof part.partNumber !== 'number' ||
      typeof part.etag !== 'string'
    ) {
      throw new BadRequestException('上传会话的分片信息无效。');
    }
    return {
      partNumber: part.partNumber,
      etag: part.etag,
    };
  });
}
