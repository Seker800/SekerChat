import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TasksService } from './tasks.service';

const url = process.env.TEST_DATABASE_URL;

test(
  'private notes require super admin membership and isolate owners and groups',
  {
    skip: !url,
  },
  async () => {
    assert.ok(url && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname));
    const db = new PrismaService({ datasourceUrl: url });
    const service = new TasksService(db);
    const ids = Array.from({ length: 6 }, () => randomUUID());
    const [owner, other, admin, member, outsider, bot] = ids;
    const groups = [randomUUID(), randomUUID(), randomUUID()];
    const [group, second, dm] = groups;

    try {
      for (const id of ids) {
        await db.user.create({
          data: {
            id,
            email: id + '@example.invalid',
            isBot: id === bot,
            role: id === admin ? 'ADMIN' : id === member ? 'MEMBER' : 'SUPER_ADMIN',
          },
        });
      }
      for (const id of groups) {
        await db.group.create({ data: { id, name: id, createdById: owner, isDM: id === dm } });
        await db.groupMember.createMany({
          data: ids
            .filter((userId) => userId !== outsider)
            .map((userId) => ({ groupId: id, userId })),
        });
      }
      await db.task.create({ data: { groupId: group, createdById: owner, content: 'shared' } });
      const note = await service.createTask(owner, group, ' private ');
      assert.equal(note.content, 'private');
      assert.deepEqual(await service.listTasks(owner, group), [note]);
      for (const user of [admin, member, outsider, bot]) {
        await assert.rejects(service.listTasks(user, group), ForbiddenException);
        await assert.rejects(service.createTask(user, group, 'blocked'), ForbiddenException);
        await assert.rejects(
          service.updateTask(user, group, note.id, { completed: true }),
          ForbiddenException,
        );
        await assert.rejects(service.deleteTask(user, group, note.id), ForbiddenException);
      }
      await assert.rejects(service.listTasks(owner, dm), ForbiddenException);
      for (const [user, id] of [
        [other, group],
        [owner, second],
      ]) {
        assert.deepEqual(await service.listTasks(user, id), []);
        await assert.rejects(
          service.updateTask(user, id, note.id, { content: 'blocked' }),
          NotFoundException,
        );
        await assert.rejects(service.deleteTask(user, id, note.id), NotFoundException);
      }
      const done = await service.updateTask(owner, group, note.id, { completed: true });
      assert.ok(done.completed && done.completedAt);
      const reopened = await service.updateTask(owner, group, note.id, { completed: false });
      assert.equal(reopened.completed, false);
      assert.equal(reopened.completedAt, null);
      await service.updateTask(owner, group, note.id, { content: 'edited privately' });
      await db.group.update({ where: { id: group }, data: { archivedAt: new Date() } });
      assert.equal((await service.listTasks(owner, group))[0]?.content, 'edited privately');
      assert.deepEqual(await service.listTasks(other, group), []);
      await assert.rejects(service.createTask(owner, group, 'blocked'), ForbiddenException);
      await assert.rejects(service.updateTask(owner, group, note.id, { completed: true }), ForbiddenException);
      await assert.rejects(service.deleteTask(owner, group, note.id), ForbiddenException);
      await db.group.update({ where: { id: group }, data: { archivedAt: null } });
      await service.deleteTask(owner, group, note.id);
      assert.deepEqual(await service.listTasks(owner, group), []);
      assert.equal(await db.message.count({ where: { groupId: group } }), 0);
      assert.equal(await db.task.count({ where: { groupId: group } }), 1);
    } finally {
      await db.group.deleteMany({ where: { id: { in: groups } } });
      await db.user.deleteMany({ where: { id: { in: ids } } });
      await db.$disconnect();
    }
  },
);
