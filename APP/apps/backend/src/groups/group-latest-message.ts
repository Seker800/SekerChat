import { MessageType, Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import type { LatestMessageSummary } from './group-types';

type LatestMessageRow = {
  groupId: string;
  createdAt: Date;
  text: string | null;
  senderId: string | null;
  type: string;
};

/**
 * Load one latest-message summary per group without materializing each group's history.
 *
 * The previous nested `messages: { take: 1 }` select made Prisma fetch every message
 * in every requested group and slice in JS. LATERAL + LIMIT 1 uses the existing
 * (groupId, eventSequence) index and stays flat as history grows.
 */
export async function loadLatestMessages(
  prisma: PrismaService,
  groupIds: string[],
): Promise<Map<string, LatestMessageSummary>> {
  const result = new Map<string, LatestMessageSummary>();
  if (groupIds.length === 0) return result;

  const rows = await prisma.$queryRaw<LatestMessageRow[]>`
    SELECT
      g.id AS "groupId",
      m."createdAt",
      m.text,
      m."senderId",
      m.type::text AS "type"
    FROM "Group" g
    LEFT JOIN LATERAL (
      SELECT CASE WHEN "revokedAt" IS NULL THEN text END AS text, "senderId", type, "createdAt"
      FROM "Message"
      WHERE "groupId" = g.id
      ORDER BY "eventSequence" DESC
      LIMIT 1
    ) m ON true
    WHERE g.id IN (${Prisma.join(groupIds)})
  `;

  for (const row of rows) {
    if (!row.senderId) continue;
    result.set(row.groupId, {
      createdAt: row.createdAt,
      text: row.text,
      senderId: row.senderId,
      type: row.type as MessageType,
    });
  }
  return result;
}

export async function loadLatestMessage(
  prisma: PrismaService,
  groupId: string,
): Promise<LatestMessageSummary | null> {
  const message = await prisma.message.findFirst({
    where: { groupId },
    orderBy: { eventSequence: 'desc' },
    select: { createdAt: true, text: true, senderId: true, type: true, revokedAt: true },
  });
  if (!message) return null;
  return {
    createdAt: message.createdAt,
    text: message.revokedAt ? null : message.text,
    senderId: message.senderId,
    type: message.type,
  };
}
