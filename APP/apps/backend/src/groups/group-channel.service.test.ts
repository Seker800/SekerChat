import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { GroupChannelService } from './group-channel.service';

test('archiveGroup delegates the complete transition to the lifecycle application service', async () => {
  const commands: Array<Record<string, unknown>> = [];
  const prisma = {
    user: { findUnique: async () => ({ displayName: '管理员', email: 'admin@example.com' }) },
  };
  const archiveGroupApplicationService = {
    execute: async (command: Record<string, unknown>) => {
      commands.push(command);
      return { changed: true, archivedAt: new Date() };
    },
  };
  const service = new GroupChannelService(
    prisma as never,
    { assertPermission: async () => undefined } as never,
    {
      getMembershipOrThrow: async () => undefined,
      ensureGroupNotDM: async () => undefined,
    } as never,
    {} as never,
    {} as never,
    { createSystemMessage: async () => undefined } as never,
    archiveGroupApplicationService as never,
    {} as never,
  );

  await service.archiveGroup(
    { sub: 'admin-1', role: 'ADMIN' } as never,
    'group-1',
    true,
    async () => ({ id: 'group-1', archivedAt: new Date() }),
  );

  assert.equal(commands.length, 1);
  assert.equal(commands[0].groupId, 'group-1');
  assert.equal(commands[0].archive, true);
  assert.equal(commands[0].reason, 'manual');
});

function buildAdminJoinService(groupOverrides: Record<string, unknown> = {}) {
  const createdMemberships: Array<Record<string, unknown>> = [];
  const prisma = {
    group: {
      findUnique: async () => ({
        id: 'group-1',
        isDM: false,
        archivedAt: null,
        ...groupOverrides,
      }),
      update: async () => undefined,
    },
    groupMember: {
      findUnique: async () => null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        createdMemberships.push(data);
      },
    },
    user: { findUnique: async () => ({ displayName: '管理员', email: 'admin@example.com' }) },
  };
  const service = new GroupChannelService(
    prisma as never,
    { assertPermission: async () => undefined } as never,
    {} as never,
    {} as never,
    {
      invalidateGroupMemberCache: async () => undefined,
      publishGroupUpdated: async () => undefined,
    } as never,
    { createSystemMessage: async () => undefined } as never,
    {} as never,
    {} as never,
  );

  return { createdMemberships, service };
}

test('admin self-join adds a regular ADMIN as MEMBER', async () => {
  const { createdMemberships, service } = buildAdminJoinService();

  await service.adminJoinGroup({ sub: 'admin-1', role: 'ADMIN' } as never, 'group-1', async () => ({
    id: 'group-1',
  }));

  assert.equal(createdMemberships.length, 1);
  assert.equal(createdMemberships[0].role, 'MEMBER');
});

test('admin self-join rejects archived channels for non-super admins', async () => {
  const { service } = buildAdminJoinService({ archivedAt: new Date() });

  await assert.rejects(
    () =>
      service.adminJoinGroup({ sub: 'admin-1', role: 'ADMIN' } as never, 'group-1', async () => ({
        id: 'group-1',
      })),
    /归档/,
  );
});

test('super admin self-join keeps the ADMIN role even when archived', async () => {
  const { createdMemberships, service } = buildAdminJoinService({ archivedAt: new Date() });

  await service.adminJoinGroup(
    { sub: 'super-1', role: 'SUPER_ADMIN' } as never,
    'group-1',
    async () => ({ id: 'group-1' }),
  );

  assert.equal(createdMemberships.length, 1);
  assert.equal(createdMemberships[0].role, 'ADMIN');
});

test('a channel creator can target existing Servers but cannot create one by name', async () => {
  const targets: string[] = [];
  const service = new GroupChannelService(
    { server: { findFirst: async ({ where }: { where: { OR: { name: string }[] } }) =>
      where.OR[0].name === 'known' ? { id: 'known-id' } : null } } as never,
    { assertPermission: async () => {}, hasPermission: async () => false } as never,
    {} as never, {} as never, {} as never, {} as never, {} as never,
    {
      normalizeName: (name: string) => name,
      resolveServer: async ({ serverId }: { serverId: string }) => {
        targets.push(serverId);
        throw new Error('existing Server reached');
      },
    } as never,
  );
  const actor = { role: 'MEMBER', sub: 'member' } as never;
  await assert.rejects(service.createGroup(actor, 'channel', { category: 'new' }), /management permission/);
  await assert.rejects(service.createGroup(actor, 'channel', { category: 'known' }), /existing Server reached/);
  await assert.rejects(service.createGroup(actor, 'channel', { serverId: 'known-id' }), /existing Server reached/);
  assert.deepEqual(targets, ['known-id', 'known-id']);
});

test('setting a cover requires a super admin and only broadcasts a successful write', async () => {
  const published: string[] = [];
  let writes = 0;
  const service = new GroupChannelService(
    { group: {
      async updateMany({ where, data }: { where: Record<string, unknown>; data: unknown }) {
        assert.equal(where.isDM, false);
        assert.equal('archivedAt' in where, false);
        assert.equal('server' in where, false);
        assert.deepEqual(data, { coverMessageId: 'image' });
        return { count: writes++ };
      },
    } } as never,
    {} as never, {} as never, {} as never,
    { publishGroupUpdated: async (id: string) => published.push(id) } as never,
    {} as never, {} as never, {} as never,
  );
  const set = (role: string) => service.setCover({ sub: 'user', role }, 'channel', 'image');
  await assert.rejects(set('ADMIN'), /超级管理员/);
  assert.equal(writes, 0);
  await assert.rejects(set('SUPER_ADMIN'), /图片消息/);
  assert.deepEqual(published, []);
  await set('SUPER_ADMIN');
  assert.deepEqual(published, ['channel']);
});
