import { Prisma } from '@prisma/client';
import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { DriveService } from '../drive/drive.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class McpHandoffsService {
  constructor(
    private readonly db: PrismaService,
    private readonly drive: DriveService,
  ) {}

  // Only files published as handoffs are readable. Never enumerate the owner's other drive entries.
  async list(ownerId: string, cursor?: string, limit = 10, query = '') {
    // Page the surviving files, not the audit trail. A deleted file must not consume a slot.
    const anchor = cursor
      ? await this.db.mcpAction.findFirst({
          where: { id: cursor, grant: { ownerId }, kind: 'handoff', status: 'done' },
          select: { id: true },
        })
      : null;
    if (cursor && !anchor) throw new BadRequestException('交接游标无效，请重新查询。');
    const rows = await this.db.$queryRaw<
      { actionId: string; id: string; name: string; createdAt: Date; device: string }[]
    >`
      SELECT a.id AS "actionId", f.id, f.name, f."createdAt", g.name AS device
      FROM "McpAction" a
      JOIN "McpGrant" g ON g.id=a."grantId"
      JOIN "DriveEntry" f ON f.id=a."resultId" AND f."ownerId"=g."ownerId"
      WHERE g."ownerId"=${ownerId} AND a.kind='handoff' AND a.status='done'
        AND strpos(lower(f.name), lower(${query})) > 0
        ${anchor ? Prisma.sql`AND (a."createdAt",a.id)<(SELECT p."createdAt",p.id FROM "McpAction" p WHERE p.id=${anchor.id})` : Prisma.empty}
      ORDER BY a."createdAt" DESC,a.id DESC LIMIT ${limit + 1}
    `;
    return {
      items: rows
        .slice(0, limit)
        .map(({ id, name, createdAt, device }) => ({ id, name, createdAt, device })),
      nextCursor: rows.length > limit ? rows[limit - 1].actionId : null,
    };
  }

  async read(ownerId: string, id: string) {
    const link = await this.db.mcpAction.findFirst({
      where: { grant: { ownerId }, kind: 'handoff', status: 'done', resultId: id },
      select: { id: true },
    });
    if (!link) throw new NotFoundException();
    const { entry, stream, contentLength } = await this.drive.getEntryStream(ownerId, id);
    try {
      if (contentLength > 65536) throw new BadRequestException();
      const chunks: Buffer[] = [];
      let bytes = 0;
      for await (const chunk of stream) {
        bytes += chunk.length;
        if (bytes > 65536) throw new BadRequestException();
        chunks.push(chunk);
      }
      return { id, name: entry.name, markdown: Buffer.concat(chunks).toString('utf8') };
    } finally {
      stream.destroy();
    }
  }
}
