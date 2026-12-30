import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { ArtifactsService } from '../artifacts/artifacts.service';
import { FilesService } from '../files/files.service';
import { PrismaService } from '../prisma/prisma.service';
import { Access, McpAccessService } from './mcp-access.service';

export class ImageResult {
  constructor(
    readonly mimeType: string,
    readonly data: string,
  ) {}
}

@Injectable()
export class McpFilesService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: McpAccessService,
    private readonly files: FilesService,
    private readonly artifacts: ArtifactsService,
  ) {}

  async read(a: Access, groupId: string, kind: 'attachment' | 'artifact', fileId: string) {
    if (!a.scopes.includes('files')) throw new ForbiddenException();
    await this.access.group(a, groupId);
    if (
      kind === 'attachment' &&
      !(await this.db.message.findFirst({
        where: { groupId, attachmentFileId: fileId, revokedAt: null },
        select: { id: true },
      }))
    )
      throw new ForbiddenException();
    const result =
      kind === 'artifact'
        ? await this.artifacts.getArtifactStream(a.ownerId, groupId, fileId)
        : await this.files.getFileStream(a.ownerId, groupId, fileId);
    const file = 'artifact' in result ? result.artifact : result.file;
    const mime = file.mimeType.split(';')[0].toLowerCase();
    const image = ['image/png', 'image/jpeg', 'image/webp'].includes(mime);
    const maxBytes = image ? 1048576 : 65536;
    try {
      if (
        !image &&
        !mime.startsWith('text/') &&
        mime !== 'application/json' &&
        !/\.(md|txt|csv|json)$/i.test(file.originalName)
      )
        throw new BadRequestException('暂不支持此文件格式。');
      if (result.contentLength > maxBytes) throw new BadRequestException('文件超过读取上限。');
      const chunks: Buffer[] = [];
      let bytes = 0;
      for await (const chunk of result.stream) {
        bytes += chunk.length;
        if (bytes > maxBytes) throw new BadRequestException('文件超过读取上限。');
        chunks.push(chunk);
      }
      const body = Buffer.concat(chunks);
      if (image) return new ImageResult(mime, body.toString('base64'));
      try {
        return {
          fileId,
          name: file.originalName,
          text: new TextDecoder('utf8', { fatal: true }).decode(body),
        };
      } catch {
        throw new BadRequestException('仅支持 UTF-8 文本。');
      }
    } finally {
      result.stream.destroy();
    }
  }
}
