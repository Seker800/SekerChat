import { Injectable } from '@nestjs/common';
import { serializeRealtimeEvent, type RealtimeEvent } from '@sekerchat/contracts';
import { WebSocket } from 'ws';
import { ConnectionRegistry } from './connection-registry.service';
import { GroupAudienceResolver } from './group-audience-resolver.service';

@Injectable()
export class RealtimeEventPublisher {
  constructor(
    private readonly registry: ConnectionRegistry,
    private readonly audienceResolver: GroupAudienceResolver,
  ) {}

  private hasReminderRecipient(audience: ReadonlySet<string>): boolean {
    // Iterate the smaller side without copying every connected socket on each broadcast.
    if (audience.size <= this.registry.clients.size) {
      for (const userId of audience) {
        if (this.registry.isConnected(userId, 'reminder')) return true;
      }
    } else {
      for (const client of this.registry.clients.values()) {
        if (client.authKind === 'reminder' && audience.has(client.userId)) return true;
      }
    }
    return false;
  }

  async publishToGroup<TPayload>(
    groupId: string,
    event: RealtimeEvent<TPayload>,
    options?: { includeUserIds?: string[]; excludeUserIds?: string[] },
  ): Promise<void> {
    if (!this.registry.clients.size) return;
    const audience = await this.audienceResolver.resolve(groupId);
    for (const userId of options?.includeUserIds ?? []) if (userId) audience.add(userId);
    for (const userId of options?.excludeUserIds ?? []) if (userId) audience.delete(userId);

    const serializedEvent = serializeRealtimeEvent(event);
    const reminderAudience =
      event.type === 'message.created.v1' && this.hasReminderRecipient(audience)
        ? await this.audienceResolver.resolveReminderAudience(groupId, BigInt(event.eventId))
        : null;
    for (const userId of audience) {
      for (const socket of this.registry.socketsFor(userId)) {
        if (
          reminderAudience &&
          this.registry.clients.get(socket)?.authKind === 'reminder' &&
          !reminderAudience.has(userId)
        )
          continue;
        if (socket.readyState === WebSocket.OPEN) socket.send(serializedEvent);
      }
    }
  }

  publishToAll(event: RealtimeEvent): void {
    if (!this.registry.clients.size) return;
    const serializedEvent = serializeRealtimeEvent(event);
    for (const socket of this.registry.clients.keys()) {
      if (socket.readyState === WebSocket.OPEN) socket.send(serializedEvent);
    }
  }
}
