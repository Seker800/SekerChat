import { previewStatus } from '../files/file-preview-state';
import { readExternalAuthor } from './external-author';
import { Injectable } from '@nestjs/common';
import { AvatarsService } from '../avatars/avatars.service';
import { FilesService } from '../files/files.service';
import { resolveFileShareStatus } from '../file-shares/file-share-state';
import type { MessageReceiptMember, SerializedMessage } from './message-record.types';
import { MessageReadReceiptService } from './message-read-receipt.service';

@Injectable()
export class MessageSerializerService {
  constructor(
    private readonly filesService: FilesService,
    private readonly avatarsService: AvatarsService,
    private readonly readReceiptService: MessageReadReceiptService,
  ) {}

  async serializeMessage(
    message: SerializedMessage,
    receiptMembers: MessageReceiptMember[],
    isLastFromSender = true,
  ) {
    // A revoked row still anchors pagination. Never generate URLs for hidden content.
    const revoked = Boolean(message.revokedAt);
    const reply = revoked || message.replyToMessage?.revokedAt ? null : message.replyToMessage;
    const [attachment, replyToAttachment] = await Promise.all([
      this.serializeAttachment(revoked ? null : message.attachmentFile),
      this.serializeAttachment(reply?.attachmentFile ?? null),
    ]);

    const author = readExternalAuthor(message.externalAuthor);
    const replyAuthor = readExternalAuthor(reply?.externalAuthor);
    return {
      source: author?.platform ?? null,
      externalAuthorId: author?.id ?? null,
      sourceOccurredAt: author?.occurredAt ?? null,
      id: message.id,
      eventSequence: message.eventSequence.toString(),
      groupId: message.groupId,
      senderId: message.senderId,
      type: message.type.toLowerCase(),
      text: revoked ? null : message.text,
      revokedAt: message.revokedAt?.toISOString() ?? null,
      editedAt: message.editedAt?.toISOString() ?? null,
      mentionedUserIds: revoked ? [] : message.mentionedUserIds,
      replyTo: reply
        ? {
            id: reply.id,
            senderId: reply.senderId,
            type: reply.type.toLowerCase(),
            textPreview: reply.text,
            sender: {
              id: reply.sender.id,
              email: reply.sender.email,
              displayName: replyAuthor?.displayName ?? reply.sender.displayName,
              avatarUrl: reply.externalAvatarFile
                ? this.filesService.createFileAccessUrl(reply.externalAvatarFile)
                : this.avatarsService.buildUserAvatarUrl(
                    reply.sender.id,
                    reply.sender.avatarStorageKey ?? null,
                  ),
            },
            attachment: replyToAttachment,
          }
        : null,
      attachment,
      readReceipt: !revoked && isLastFromSender
        ? this.readReceiptService.buildReadReceipt(message, receiptMembers)
        : null,
      createdAt: message.createdAt,
      sender: {
        id: message.sender.id,
        email: message.sender.email,
        displayName: author?.displayName ?? message.sender.displayName,
        avatarUrl: message.externalAvatarFile
          ? this.filesService.createFileAccessUrl(message.externalAvatarFile)
          : this.avatarsService.buildUserAvatarUrl(
              message.sender.id,
              message.sender.avatarStorageKey ?? null,
            ),
      },
    };
  }

  private async serializeAttachment(
    attachmentFile:
      | SerializedMessage['attachmentFile']
      | NonNullable<SerializedMessage['replyToMessage']>['attachmentFile']
      | null,
  ) {
    if (!attachmentFile) {
      return null;
    }

    const share = attachmentFile.share;
    const dimensions = await this.filesService.resolveRenderableImageDimensions(attachmentFile);
    const inlineThumbnail = this.filesService.shouldExposeInlineThumbnail(
      attachmentFile.mimeType,
      attachmentFile.thumbnailStorageKey,
    );
    const directThumbnailUrl = inlineThumbnail
      ? await this.filesService.createThumbnailViewUrl(attachmentFile)
      : null;

    return {
      id: attachmentFile.id,
      fileId: attachmentFile.id,
      groupId: attachmentFile.groupId,
      uploaderId: attachmentFile.uploaderId,
      originalName: attachmentFile.originalName,
      mimeType: attachmentFile.mimeType,
      size: Number(attachmentFile.size),
      createdAt: attachmentFile.createdAt,
      width: dimensions.width,
      height: dimensions.height,
      contentUrl: this.filesService.createFileAccessUrl(attachmentFile),
      thumbnailStatus: previewStatus(attachmentFile.previewJob, attachmentFile.thumbnailStorageKey),
      thumbnailError: attachmentFile.previewJob?.lastError
        ? '缩略图生成失败，可重试或点击查看原图。'
        : null,
      thumbnailUrl: inlineThumbnail
        ? this.filesService.createThumbnailAccessUrl({
            id: attachmentFile.id,
            groupId: attachmentFile.groupId,
          })
        : null,
      thumbnailDirectUrl: directThumbnailUrl,
      isSharing:
        share !== null && share !== undefined
          ? resolveFileShareStatus({
              expiresAt: share.expiresAt,
              revokedAt: share.revokedAt,
              revokedReason: share.revokedReason,
              groupArchivedAt: attachmentFile.group?.archivedAt ?? null,
            }) === 'ACTIVE'
          : false,
      kind: (attachmentFile.mimeType.startsWith('image/') ? 'image' : 'file') as 'image' | 'file',
    };
  }
}
