import { Injectable } from '@nestjs/common';
import { MessageRealtimePublisher } from '../realtime/message-realtime-publisher.service';
import { MessageReadReceiptService } from './message-read-receipt.service';
import { MessageSerializerService } from './message-serializer.service';
import type { SerializedMessage } from './message-record.types';

@Injectable()
export class MessageApplicationService {
  constructor(
    private readonly readReceiptService: MessageReadReceiptService,
    private readonly serializerService: MessageSerializerService,
    private readonly realtimePublisher: MessageRealtimePublisher,
  ) {}

  async serializeUserMessage(message: SerializedMessage) {
    const receiptMembers = await this.readReceiptService.listMessageReceiptMembers(message.groupId);
    return this.serializerService.serializeMessage(message, receiptMembers);
  }

  async deliverUserMessageCreated(message: SerializedMessage): Promise<void> {
    // Read receipts are meaningful to the sender only and already travel with the
    // HTTP response. Broadcast a receipt-free payload instead of shipping an
    // O(members) unread list to every connection for every message.
    const serializedMessage = await this.serializerService.serializeMessage(
      message,
      [],
      false,
    );
    if (message.revokedAt) {
      await this.realtimePublisher.publishUpdated(
        message.groupId,
        message.id,
        serializedMessage,
      );
      return;
    }
    await this.realtimePublisher.publishCreated(
      message.groupId,
      message.eventSequence,
      serializedMessage,
    );
  }
}
