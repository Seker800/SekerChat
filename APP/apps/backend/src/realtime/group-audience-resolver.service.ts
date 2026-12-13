import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const GROUP_MEMBER_CACHE_TTL_MS = 30_000;

const MAX_CACHED_GROUPS = 512;

@Injectable()
export class GroupAudienceResolver {
  private readonly cache = new Map<string, { userIds: Set<string>; expiresAt: number }>();
  private readonly pending = new Map<string, Promise<Set<string>>>();

  constructor(private readonly prismaService: PrismaService) {}

  async resolve(groupId: string): Promise<Set<string>> {
    const cached = this.cache.get(groupId);
    if (cached && cached.expiresAt > Date.now()) return new Set(cached.userIds);

    let read = this.pending.get(groupId);
    if (!read) {
      const request: Promise<Set<string>> = this.loadMembers(groupId)
        .then((userIds) => {
          // Membership changed during the read. Never publish or cache that snapshot.
          if (this.pending.get(groupId) !== request) return this.resolve(groupId);
          this.cache.delete(groupId);
          if (this.cache.size >= MAX_CACHED_GROUPS) {
            const oldest = this.cache.keys().next();
            if (!oldest.done) this.cache.delete(oldest.value);
          }
          this.cache.set(groupId, { userIds, expiresAt: Date.now() + GROUP_MEMBER_CACHE_TTL_MS });
          return userIds;
        })
        .finally(() => {
          if (this.pending.get(groupId) === request) this.pending.delete(groupId);
        });
      this.pending.set(groupId, request);
      read = request;
    }
    // Publishers may apply per-event additions and exclusions to their own copy.
    return new Set(await read);
  }

  private async loadMembers(groupId: string): Promise<Set<string>> {
    const members = await this.prismaService.groupMember.findMany({
      where: { groupId },
      select: { userId: true },
    });
    return new Set(members.map((member) => member.userId));
  }

  invalidate(groupId: string): void {
    this.pending.delete(groupId);
    this.cache.delete(groupId);
  }

  async resolveReminderAudience(groupId: string, eventSequence: bigint): Promise<Set<string>> {
    // Notification preferences must be read fresh; membership cache TTL must not delay mute.
    const members = await this.prismaService.groupMember.findMany({
      where: {
        groupId,
        notificationsMuted: false,
        notificationsMutedThroughEventSequence: { lt: eventSequence },
      },
      select: { userId: true },
    });
    return new Set(members.map((member) => member.userId));
  }
}
