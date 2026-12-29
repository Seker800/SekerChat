import type { Prisma } from '@prisma/client';

// Compare inside the UPDATE. Another request may commit after our initial read.
export function advanceMemberCursor(groupId: string, userId: string, sequence: bigint) {
  return {
    where: {
      groupId,
      userId,
      OR: [{ lastReadEventSequence: null }, { lastReadEventSequence: { lt: sequence } }],
    },
    data: { lastReadEventSequence: sequence },
  } satisfies Prisma.GroupMemberUpdateManyArgs;
}

export function advanceGroupActivity(groupId: string, createdAt: Date) {
  return {
    where: { id: groupId, updatedAt: { lt: createdAt } },
    data: { updatedAt: createdAt },
  } satisfies Prisma.GroupUpdateManyArgs;
}
