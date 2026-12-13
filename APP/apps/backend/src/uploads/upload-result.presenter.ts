import { ServiceUnavailableException } from '@nestjs/common';
import { UploadKind, type SubscriptionAttachmentUsage } from '@prisma/client';
import type { AlbumStorageService } from '../album/album-storage.service';
import type { ArtifactStorageService } from '../artifacts/artifact-storage.service';
import type { FilesService } from '../files/files.service';
import type { FinalizedUploadResult } from './upload-session.types';

export type TransactionResult =
  | {
      kind: typeof UploadKind.CHAT_ATTACHMENT;
      createdFileObject: {
        id: string;
        groupId: string;
        originalName: string;
        mimeType: string;
        size: bigint;
        createdAt: Date;
        uploaderId: string;
        thumbnailStorageKey: string | null;
        imageWidth: number | null;
        imageHeight: number | null;
      };
    }
  | {
      kind: typeof UploadKind.ARTIFACT;
      createdArtifact: {
        id: string;
        groupId: string;
        uploaderId: string;
        originalName: string;
        storedName: string;
        relativePath: string;
        mimeType: string;
        size: bigint;
        createdAt: Date;
      };
    }
  | {
      kind: typeof UploadKind.SUBSCRIPTION_ATTACHMENT;
      attachment: {
        id: string;
        postId: string;
        uploaderId: string;
        originalName: string;
        mimeType: string;
        size: bigint;
        sha256: string | null;
        downloadCount: bigint;
        usage: SubscriptionAttachmentUsage;
        createdAt: Date;
      };
    }
  | {
      kind: typeof UploadKind.DRIVE_FILE;
      file: {
        id: string;
        name: string;
        mimeType: string | null;
        size: bigint;
        createdAt: Date;
      };
    }
  | {
      kind: typeof UploadKind.ALBUM_PHOTO;
      photo: { id: string; width: number; height: number; createdAt: Date; revision?: bigint };
      duplicate: boolean;
    };

// Use an explicit field list on both completion and replay. Storage keys and internal
// media revisions are never part of the client response.
export function presentChatAttachment(
  file: Extract<TransactionResult, { kind: 'CHAT_ATTACHMENT' }>['createdFileObject'],
  files: Pick<
    FilesService,
    | 'createDirectFileAccessUrl'
    | 'createDirectFileMetadataUrl'
    | 'shouldExposeInlineThumbnail'
    | 'createThumbnailAccessUrl'
  >,
): FinalizedUploadResult {
  return {
    kind: UploadKind.CHAT_ATTACHMENT,
    file: {
      id: file.id,
      groupId: file.groupId,
      originalName: file.originalName,
      mimeType: file.mimeType,
      size: Number(file.size),
      width: file.imageWidth ?? null,
      height: file.imageHeight ?? null,
      createdAt: file.createdAt,
      contentUrl: files.createDirectFileAccessUrl({
        id: file.id,
        groupId: file.groupId,
      }),
      metadataUrl: files.createDirectFileMetadataUrl({
        id: file.id,
        groupId: file.groupId,
      }),
      thumbnailUrl: files.shouldExposeInlineThumbnail(file.mimeType, file.thumbnailStorageKey)
        ? files.createThumbnailAccessUrl({ id: file.id, groupId: file.groupId })
        : null,
      uploaderId: file.uploaderId,
      kindLabel: file.mimeType.startsWith('image/') ? 'image' : 'file',
    },
  };
}

export function presentSubscriptionAttachment(
  attachment: Extract<TransactionResult, { kind: 'SUBSCRIPTION_ATTACHMENT' }>['attachment'],
): FinalizedUploadResult {
  if (!attachment.sha256)
    throw new ServiceUnavailableException('上传已完成，但文章附件记录暂时不可用。');
  return {
    kind: UploadKind.SUBSCRIPTION_ATTACHMENT,
    attachment: {
      id: attachment.id,
      postId: attachment.postId,
      uploaderId: attachment.uploaderId,
      originalName: attachment.originalName,
      mimeType: attachment.mimeType,
      size: Number(attachment.size),
      sha256: attachment.sha256,
      downloadCount: Number(attachment.downloadCount),
      usage: attachment.usage,
      createdAt: attachment.createdAt,
    },
  };
}

export function presentArtifact(
  artifact: Extract<TransactionResult, { kind: 'ARTIFACT' }>['createdArtifact'],
  storage: Pick<ArtifactStorageService, 'createArtifactContentUrl' | 'createArtifactMetadataUrl'>,
): FinalizedUploadResult {
  return {
    kind: UploadKind.ARTIFACT,
    artifact: {
      id: artifact.id,
      groupId: artifact.groupId,
      uploaderId: artifact.uploaderId,
      originalName: artifact.originalName,
      storedName: artifact.storedName,
      relativePath: artifact.relativePath,
      mimeType: artifact.mimeType,
      size: Number(artifact.size),
      createdAt: artifact.createdAt,
      contentUrl: storage.createArtifactContentUrl({
        id: artifact.id,
        groupId: artifact.groupId,
      }),
      metadataUrl: storage.createArtifactMetadataUrl({
        id: artifact.id,
        groupId: artifact.groupId,
      }),
    },
  };
}

export function presentAlbumPhoto(
  photo: Extract<TransactionResult, { kind: 'ALBUM_PHOTO' }>['photo'],
  mimeType: string,
  duplicate: boolean,
  storage: Pick<AlbumStorageService, 'contentUrl' | 'thumbnailUrl'>,
): FinalizedUploadResult {
  return {
    kind: UploadKind.ALBUM_PHOTO,
    photo: {
      id: photo.id,
      width: photo.width,
      height: photo.height,
      createdAt: photo.createdAt,
      contentUrl: storage.contentUrl(photo.id),
      thumbnailUrl: mimeType === 'video/mp4' ? null : storage.thumbnailUrl(photo.id),
      duplicate,
    },
  };
}
