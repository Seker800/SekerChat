import { Injectable } from '@nestjs/common';
import { AvatarsService } from '../avatars/avatars.service';
import {
  READ_RECEIPT_WINDOW_MS,
  type MessageReceiptMember,
  type SerializedMessage,
  type SerializedReadReceiptMember,
} from './message-record.types';
import { PrismaService } from '../prisma/prisma.service';

export function isInReadReceiptWindow(createdAt: Date): boolean {
  return Date.now() - createdAt.getTime() <= READ_RECEIPT_WINDOW_MS;
}

@Injectable()
export class MessageReadReceiptService {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly avatarsService: AvatarsService,
  ) {}

  async touchGroupAndReadReceipt(
    groupId: string,
    userId: string,
    createdAt: Date,
    eventSequence: bigint,
  ): Promise<void> {
    // Outbox effects are at-least-once, so a replayed event may call this with an
    // older message. Guard both writes: a cursor and a channel timestamp must
    // never move backwards just because a delivery was retried.
    await this.prismaService.$transaction([
      this.prismaService.group.updateMany({
        where: { id: groupId, updatedAt: { lt: createdAt } },
        data: {
          updatedAt: createdAt,
        },
      }),
      this.prismaService.groupMember.updateMany({
        where: {
          groupId,
          userId,
          OR: [
            { lastReadEventSequence: null },
            { lastReadEventSequence: { lt: eventSequence } },
          ],
        },
        data: { lastReadEventSequence: eventSequence },
      }),
    ]);
  }

  async listMessageReceiptMembers(groupId: string): Promise<MessageReceiptMember[]> {
    const members = await this.prismaService.groupMember.findMany({
      where: { groupId },
      orderBy: [{ joinedAt: 'asc' }],
      select: {
        userId: true,
        lastReadEventSequence: true,
        user: {
          select: {
            email: true,
            displayName: true,
            avatarStorageKey: true,
            isBot: true,
          },
        },
      },
    });

    return members.map((member) => ({
      userId: member.userId,
      email: member.user.email,
      displayName: member.user.displayName,
      avatarStorageKey: member.user.avatarStorageKey,
      lastReadEventSequence: member.lastReadEventSequence,
      isBot: member.user.isBot,
    }));
  }

  serializeReceiptMember(member: MessageReceiptMember): SerializedReadReceiptMember {
    return {
      userId: member.userId,
      email: member.email,
      displayName: member.displayName,
      avatarUrl: this.avatarsService.buildUserAvatarUrl(member.userId, member.avatarStorageKey),
    };
  }

  buildReadReceipt(
    message: Pick<SerializedMessage, 'senderId' | 'eventSequence' | 'createdAt'>,
    receiptMembers: MessageReceiptMember[],
  ) {
    if (!isInReadReceiptWindow(message.createdAt)) {
      return null;
    }

    const readBy: SerializedReadReceiptMember[] = [];
    const unreadBy: SerializedReadReceiptMember[] = [];

    for (const member of receiptMembers) {
      if (member.userId === message.senderId || member.isBot) continue;
      const target = member.lastReadEventSequence !== null && member.lastReadEventSequence >= message.eventSequence
        ? readBy
        : unreadBy;
      target.push(this.serializeReceiptMember(member));
    }

    return {
      totalRecipients: readBy.length + unreadBy.length,
      readCount: readBy.length,
      unreadCount: unreadBy.length,
      readBy,
      unreadBy,
    };
  }
}
