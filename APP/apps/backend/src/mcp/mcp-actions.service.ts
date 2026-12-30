import { isDeepStrictEqual as samePreview } from 'node:util';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { McpAction, Prisma } from '@prisma/client';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { CreateMessageType } from '../messages/dto/create-message.dto';
import { MessagesService } from '../messages/messages.service';
import { OpsService } from '../ops/ops.service';
import { TasksService } from '../tasks/tasks.service';
import { WorkStatusConfigService } from '../system-config/work-status-config.service';
import { Access, digest, McpAccessService } from './mcp-access.service';
import { McpHandoffsService } from './mcp-handoffs.service';
import type { JwtPayload } from '../common/jwt-payload.interface';

export const id = z.string().trim().min(1).max(128);
const requestId = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{8,100}$/)
  .describe('本次操作唯一编号，重试必须沿用');
export const actions = {
  message: z.strictObject({
    requestId,
    groupId: id,
    text: z.string().trim().min(1).max(10000),
    replyToMessageId: id.optional(),
  }),
  state: z.strictObject({
    requestId,
    groupId: id,
    status: z.string().trim().min(1).max(50),
    reason: z.string().trim().max(500).optional(),
  }),
  handoff: z.strictObject({
    requestId,
    title: z.string().trim().min(1).max(80),
    markdown: z.string().trim().min(1).max(16000),
  }),
  note: z.strictObject({ requestId, groupId: id, content: z.string().trim().min(1).max(500) }),
  complete: z.strictObject({ requestId, groupId: id, noteId: id, completed: z.boolean() }),
};
type Kind = keyof typeof actions;
export const scopeFor = {
  message: 'message',
  state: 'state',
  handoff: 'handoffs',
  note: 'notes',
  complete: 'notes',
} as const;
function receipt(row: McpAction) {
  return {
    id: row.id,
    kind: row.kind,
    requestId: row.requestId,
    status: row.status === 'pending' && row.expiresAt <= new Date() ? 'expired' : row.status,
    resultId: row.resultId,
    ...(row.status === 'pending' &&
      row.expiresAt > new Date() && {
        expiresAt: row.expiresAt,
        approval: '请本人在网站管理 → MCP 接入核对并确认，尚未执行。',
      }),
  };
}

@Injectable()
export class McpActionsService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: McpAccessService,
    private readonly messages: MessagesService,
    private readonly ops: OpsService,
    private readonly notes: TasksService,
    private readonly handoffs: McpHandoffsService,
    private readonly statuses: WorkStatusConfigService,
  ) {}

  @Interval(60000)
  async expire() {
    await this.db.mcpAction.updateMany({
      where: { status: 'running', updatedAt: { lt: new Date(Date.now() - 15 * 60000) } },
      data: { status: 'check_required' },
    });
    await this.db.mcpAction.updateMany({
      where: { status: 'pending', expiresAt: { lte: new Date() } },
      data: { status: 'expired', preview: Prisma.DbNull },
    });
  }

  async status(a: Access, requestId: string) {
    const row = await this.db.mcpAction.findUnique({
      where: { grantId_requestId: { grantId: a.grantId, requestId } },
    });
    if (!row) throw new NotFoundException();
    return receipt(row);
  }

  private async preview(a: Access, kind: 'message' | 'state', raw: unknown) {
    const input = actions[kind].parse(raw);
    const group = await this.access.group(a, input.groupId, true);
    const target = { name: group.name, server: group.server?.name ?? null };
    if ('text' in input) {
      if (
        input.replyToMessageId &&
        !(await this.db.message.findFirst({
          where: { id: input.replyToMessageId, groupId: group.id, revokedAt: null },
          select: { id: true },
        }))
      )
        throw new BadRequestException('引用消息不可用');
      return { input, target };
    }
    const def = (await this.statuses.getDefinitions()).find((d) => d.name === input.status);
    if (!def) throw new BadRequestException('请从工作区状态列表选择');
    return {
      input,
      target,
      from: group.workState?.status ?? '初始',
      version: group.workState?.updatedAt.toISOString() ?? null,
      archive: !!def.isArchive,
    };
  }

  async request(a: Access, kind: Kind, raw: unknown) {
    if (!a.scopes.includes(scopeFor[kind])) throw new ForbiddenException();
    const input = actions[kind].parse(raw);
    const { requestId } = input;
    const grantId = a.grantId;
    const fingerprint = digest(JSON.stringify([kind, input]));
    const where = { grantId_requestId: { grantId, requestId } };
    const replay = (existing: McpAction) => {
      if (existing.fingerprint !== fingerprint)
        throw new ConflictException('请求编号已用于其他内容。');
      return receipt(existing);
    };
    const existing = await this.db.mcpAction.findUnique({ where });
    if (existing) return replay(existing);
    const preview =
      kind === 'message' || kind === 'state' ? await this.preview(a, kind, input) : undefined;
    const groupId = 'groupId' in input ? input.groupId : null;
    if (groupId && !preview) await this.access.group(a, groupId, true);
    // Concurrent identical calls share one durable claim, even before its result is known.
    const [row] = await this.db.mcpAction.createManyAndReturn({
      skipDuplicates: true,
      data: {
        kind,
        grantId,
        groupId,
        requestId,
        fingerprint,
        preview,
        status: preview ? 'pending' : 'running',
        expiresAt: new Date(Date.now() + 900000),
      },
    });
    if (!row) return replay(await this.db.mcpAction.findUniqueOrThrow({ where }));
    if (preview) return receipt(row);
    if ('markdown' in input) {
      return this.track(row, () =>
        this.handoffs.save(a.ownerId, row.id, input.title, input.markdown),
      );
    }
    return this.execute(row, async () => {
      if ('content' in input) return this.notes.createTask(a.ownerId, input.groupId, input.content);
      if ('noteId' in input)
        return this.notes.updateTask(a.ownerId, input.groupId, input.noteId, {
          completed: input.completed,
        });
      throw new ForbiddenException();
    });
  }

  async decide(user: JwtPayload, id: string, approve: boolean) {
    await this.access.assertOwner(user);
    const row = await this.db.mcpAction.findFirst({
      where: { id, grant: { ownerId: user.sub }, status: 'pending', expiresAt: { gt: new Date() } },
    });
    if (!row || (row.kind !== 'message' && row.kind !== 'state'))
      throw new ConflictException('请求已处理或过期。');
    const a = await this.access.resolve({ id: row.grantId });
    if (!a.scopes.includes(row.kind)) throw new ForbiddenException();
    const claim = await this.db.mcpAction.updateMany({
      where: {
        id,
        status: 'pending',
        expiresAt: { gt: new Date() },
        grant: { revokedAt: null, expiresAt: { gt: new Date() } },
      },
      data: { status: approve ? 'running' : 'rejected', preview: Prisma.DbNull },
    });
    if (!claim.count) throw new ConflictException();
    if (!approve) return { status: 'rejected' };
    return this.execute(row, async () => {
      const current = await this.preview(
        a,
        row.kind as 'message' | 'state',
        (row.preview as Prisma.JsonObject).input,
      );
      if (!samePreview(current, row.preview))
        throw new ConflictException('目标或状态已变化，请重新发起。');
      const { input } = current;
      if ('text' in input)
        return this.messages.createMessage(user.sub, input.groupId, {
          type: CreateMessageType.TEXT,
          text: input.text,
          replyToMessageId: input.replyToMessageId,
          clientMessageId: row.id,
        });
      if (current.version === undefined || current.archive === undefined)
        throw new ConflictException();
      return this.ops.setGroupWorkState(
        user,
        input.groupId,
        { status: input.status, reason: input.reason },
        {
          actorType: 'human_user',
          expected: { version: current.version, archive: current.archive },
        },
      );
    });
  }

  // Never retry an ambiguous downstream commit automatically.
  private async execute(row: McpAction, run: () => Promise<{ id: string }>) {
    return this.track(row, async () => {
      const result = await run();
      return this.db.mcpAction.update({
        where: { id: row.id },
        data: { status: 'done', resultId: result.id },
      });
    });
  }

  private async track(row: McpAction, run: () => Promise<McpAction>) {
    try {
      return receipt(await run());
    } catch (error) {
      await this.db.mcpAction.updateMany({
        where: { id: row.id, status: 'running' },
        data: { status: 'check_required' },
      });
      throw error;
    }
  }
}
