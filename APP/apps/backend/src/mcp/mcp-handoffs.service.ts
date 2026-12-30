import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { DriveService } from '../drive/drive.service';
import { DriveStorageService } from '../drive/drive-storage.service';
import { validateDriveUpload } from '../drive/drive-upload';
import { ObjectStorageGateway } from '../files/object-storage.gateway';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class McpHandoffsService {
  constructor(
    private readonly db: PrismaService,
    private readonly drive: DriveService,
    private readonly keys: DriveStorageService,
    private readonly storage: ObjectStorageGateway,
  ) {}

  // Only files published as handoffs are readable. Never enumerate the owner's other drive entries.
  async list(ownerId: string, cursor?: string, limit = 10) {
    const rows = await this.db.mcpAction.findMany({
      where: { grant: { ownerId }, kind: 'handoff', status: 'done', resultId: { not: null } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      select: { id: true, resultId: true, grant: { select: { name: true } } },
    });
    const visible = rows.slice(0, limit);
    const files = await this.db.driveEntry.findMany({
      where: { ownerId, id: { in: visible.map((r) => r.resultId!) } },
      select: { id: true, name: true, createdAt: true },
    });
    return {
      items: visible.flatMap((row) => {
        const file = files.find((f) => f.id === row.resultId);
        return file ? [{ ...file, device: row.grant.name }] : [];
      }),
      nextCursor: rows.length > limit ? visible[limit - 1].id : null,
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

  async save(ownerId: string, title: string, markdown: string) {
    const name = 'MCP - ' + title + '.md';
    const body = Buffer.from(markdown);
    const mimeType = 'text/markdown; charset=utf-8';
    validateDriveUpload(name, BigInt(body.length));
    const storageKey = this.keys.buildStorageKey(ownerId, name);
    await this.storage.put(storageKey, body, mimeType);
    try {
      return await this.db.$transaction((tx) =>
        this.drive.createEntryFromUpload(tx, {
          ownerId,
          parentId: null,
          name,
          storageKey,
          mimeType,
          size: BigInt(body.length),
        }),
      );
    } catch (error) {
      // A lost commit response must never delete a successfully registered object.
      if (!(await this.drive.findEntryByStorageKey(storageKey)))
        await this.keys.enqueuePurge([storageKey]);
      throw error;
    }
  }
}
