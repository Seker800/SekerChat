import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateTaskDto } from './dto/update-task.dto';

const noteSelect = {
  id: true,
  groupId: true,
  content: true,
  completed: true,
  createdAt: true,
  completedAt: true,
  createdBy: { select: { id: true, displayName: true, email: true } },
} as const;

function noteContent(content: string) {
  const trimmed = content?.trim();
  if (!trimmed) throw new BadRequestException('Note content is required.');
  return trimmed;
}

@Injectable()
export class TasksService {
  constructor(private readonly prismaService: PrismaService) {}

  private async noteScope(userId: string, groupId: string, access: 'read' | 'write') {
    const member = await this.prismaService.groupMember.findFirst({
      where: {
        groupId,
        userId,
        group: {
          isDM: false,
          ...(access === 'write' ? { archivedAt: null } : {}),
          OR: [{ serverId: null }, { server: { hiddenAt: null } }],
        },
        user: { role: 'SUPER_ADMIN', isBot: false, disabledAt: null },
      },
      select: { userId: true },
    });
    if (!member) throw new ForbiddenException('Private notes are unavailable.');
    return { groupId, createdById: userId };
  }

  // A wider channel grant must never widen access to another member's private notes.
  async pageNotes(
    userId: string,
    visible: Prisma.GroupWhereInput,
    options: { groupId?: string; completed?: boolean; cursor?: string; limit: number },
  ) {
    const { groupId, completed, cursor, limit } = options;
    if (groupId) await this.noteScope(userId, groupId, 'read');
    const where: Prisma.PrivateNoteWhereInput = {
      createdById: userId,
      groupId,
      completed,
      group: {
        AND: [
          visible,
          {
            isDM: false,
            OR: [{ serverId: null }, { server: { hiddenAt: null } }],
            members: {
              some: { userId, user: { role: 'SUPER_ADMIN', isBot: false, disabledAt: null } },
            },
          },
        ],
      },
    };
    if (
      cursor &&
      !(await this.prismaService.privateNote.findFirst({
        where: { ...where, id: cursor },
        select: { id: true },
      }))
    )
      throw new BadRequestException('备注游标失效，请重新查询。');
    const rows = await this.prismaService.privateNote.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      select: {
        id: true,
        content: true,
        completed: true,
        createdAt: true,
        completedAt: true,
        groupId: true,
        group: { select: { name: true, serverId: true } },
      },
    });
    return {
      items: rows.slice(0, limit),
      nextCursor: rows.length > limit ? rows[limit - 1].id : null,
    };
  }

  async listTasks(userId: string, groupId: string) {
    const scope = await this.noteScope(userId, groupId, 'read');
    return this.prismaService.privateNote.findMany({
      where: scope,
      select: noteSelect,
      orderBy: [{ completed: 'asc' }, { createdAt: 'desc' }],
    });
  }

  async createTask(userId: string, groupId: string, content: string) {
    const scope = await this.noteScope(userId, groupId, 'write');
    return this.prismaService.privateNote.create({
      data: { ...scope, content: noteContent(content) },
      select: noteSelect,
    });
  }

  async updateTask(userId: string, groupId: string, taskId: string, dto: UpdateTaskDto) {
    const scope = await this.noteScope(userId, groupId, 'write');
    const [note] = await this.prismaService.privateNote.updateManyAndReturn({
      where: { ...scope, id: taskId },
      data: {
        content: dto.content === undefined ? undefined : noteContent(dto.content),
        ...(typeof dto.completed === 'boolean'
          ? { completed: dto.completed, completedAt: dto.completed ? new Date() : null }
          : {}),
      },
      select: noteSelect,
    });
    if (!note) throw new NotFoundException('Note not found.');
    return note;
  }

  async deleteTask(userId: string, groupId: string, taskId: string) {
    const scope = await this.noteScope(userId, groupId, 'write');
    const { count } = await this.prismaService.privateNote.deleteMany({
      where: { ...scope, id: taskId },
    });
    if (!count) throw new NotFoundException('Note not found.');
  }
}
