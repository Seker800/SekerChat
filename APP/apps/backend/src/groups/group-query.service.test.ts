import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { GroupQueryService } from './group-query.service';
import { GroupMembershipService } from './group-membership.service';
import { GroupPresenter, GroupSerializePrefetch } from './group-presenter.service';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';

test('buildGroupSerializePrefetch batches category and user lookups', async () => {
  const categoryQueries: string[][] = [];
  const userQueries: string[][] = [];

  const prismaService = {
    category: {
      findMany: async ({ where }: { where: { name: { in: string[] } } }) => {
        categoryQueries.push(where.name.in);
        return where.name.in.map((name: string) => ({ name, avatarStorageKey: `avatar-${name}` }));
      },
    },
    user: {
      findMany: async ({ where }: { where: { id: { in: string[] } } }) => {
        userQueries.push(where.id.in);
        return where.id.in.map((id: string) => ({ id, displayName: `User ${id}` }));
      },
    },
  };

  const membershipService = {} as GroupMembershipService;
  const presenter = {} as GroupPresenter;

  const service = new (GroupQueryService as any)(prismaService, membershipService, presenter);

  const groups = [
    { category: 'engineering', artifactsConfirmedByUserId: 'user-1' },
    { category: 'engineering', artifactsConfirmedByUserId: null },
    { category: 'design', artifactsConfirmedByUserId: 'user-2' },
    { category: 'design', artifactsConfirmedByUserId: 'user-1' },
  ];

  const prefetch = await service.buildGroupSerializePrefetch(groups);

  // Categories deduped to one batch query
  assert.equal(categoryQueries.length, 1);
  assert.deepEqual(categoryQueries[0]!.sort(), ['design', 'engineering']);

  // Users deduped to one batch query
  assert.equal(userQueries.length, 1);
  assert.deepEqual(userQueries[0]!.sort(), ['user-1', 'user-2']);

  assert.equal(prefetch.categoryAvatars.get('engineering'), 'avatar-engineering');
  assert.equal(prefetch.categoryAvatars.get('design'), 'avatar-design');
  assert.equal(prefetch.userDisplayNames.get('user-1'), 'User user-1');
  assert.equal(prefetch.userDisplayNames.get('user-2'), 'User user-2');
});

test('buildGroupSerializePrefetch handles empty confirmedByUserIds', async () => {
  const userQueries: string[][] = [];

  const prismaService = {
    category: {
      findMany: async () => [],
    },
    user: {
      findMany: async ({ where }: { where: { id: { in: string[] } } }) => {
        userQueries.push(where.id.in);
        return [];
      },
    },
  };

  const service = new (GroupQueryService as any)(
    prismaService,
    {} as GroupMembershipService,
    {} as GroupPresenter,
    { hasPermission: async () => false } as never,
  );

  const prefetch = await service.buildGroupSerializePrefetch([
    { category: 'engineering', artifactsConfirmedByUserId: null },
  ]);

  // No user query when all confirmedByUserId are null
  assert.equal(userQueries.length, 0);
  assert.equal(prefetch.userDisplayNames.size, 0);
});

test('buildGroupSerializePrefetch handles empty category list', async () => {
  const categoryQueries: string[][] = [];

  const prismaService = {
    category: {
      findMany: async ({ where }: { where: { name: { in: string[] } } }) => {
        categoryQueries.push(where.name.in);
        return [];
      },
    },
    user: {
      findMany: async () => [],
    },
  };

  const service = new (GroupQueryService as any)(
    prismaService,
    {} as GroupMembershipService,
    {} as GroupPresenter,
    { hasPermission: async () => false } as never,
  );

  const prefetch = await service.buildGroupSerializePrefetch([]);

  // No category query when no groups
  assert.equal(categoryQueries.length, 0);
  assert.equal(prefetch.categoryAvatars.size, 0);
});

test('listGroups passes prefetch to serializeGroup', async () => {
  const prefetchPassed: GroupSerializePrefetch[] = [];
  const groups = [
    {
      id: 'group-1',
      category: 'engineering',
      artifactsConfirmedByUserId: null,
    },
    {
      id: 'group-2',
      category: 'design',
      artifactsConfirmedByUserId: 'user-c',
    },
  ];

  const prismaService = {
    group: {
      findMany: async () => groups,
    },
    category: {
      findMany: async () => [
        { name: 'engineering', avatarStorageKey: 'a1' },
        { name: 'design', avatarStorageKey: 'a2' },
      ],
    },
    user: {
      findMany: async () => [{ id: 'user-c', displayName: 'Charlie' }],
    },
    groupMember: {
      findMany: async () => [],
    },
    $queryRaw: async () => [],
  };

  const membershipService = {
    getMembershipOrThrow: async () => ({ role: 'MEMBER' }),
  } as any;

  const presenter = {
    serializeGroup: async (
      _group: any,
      _userId: string,
      _role: any,
      _unread: number,
      prefetch?: GroupSerializePrefetch,
    ) => {
      prefetchPassed.push(prefetch!);
      return { id: _group.id };
    },
  } as GroupPresenter;

  const service = new GroupQueryService(prismaService as any, membershipService, presenter, {
    hasPermission: async () => false,
  } as never);

  await service.listGroups('user-1', false);

  assert.equal(prefetchPassed.length, 2);
  // Both calls received the same prefetch object
  assert.equal(prefetchPassed[0], prefetchPassed[1]);
  assert.ok(prefetchPassed[0]!.categoryAvatars.has('engineering'));
  assert.ok(prefetchPassed[0]!.categoryAvatars.has('design'));
  assert.equal(prefetchPassed[0]!.userDisplayNames.get('user-c'), 'Charlie');
});

test('getGroup does not pass prefetch (single group, no batching needed)', async () => {
  const prefetchPassed: (GroupSerializePrefetch | undefined)[] = [];

  const group = {
    id: 'group-1',
    category: 'engineering',
    artifactsConfirmedByUserId: null,
  };

  const prismaService = {
    group: {
      findUnique: async () => group,
    },
    groupMember: {
      findMany: async () => [{ groupId: 'group-1', userId: 'user-1', lastReadEventSequence: 0n }],
    },
    message: {
      findFirst: async () => null,
    },
    $queryRaw: async () => [],
  };

  const membershipService = {
    getMembershipOrThrow: async () => ({ role: 'MEMBER' }),
  } as any;

  const presenter = {
    serializeGroup: async (
      _group: any,
      _role: any,
      _userId: string,
      _unread: number,
      prefetch?: GroupSerializePrefetch,
    ) => {
      prefetchPassed.push(prefetch);
      return { id: _group.id };
    },
  } as GroupPresenter;

  const service = new GroupQueryService(prismaService as any, membershipService, presenter, {
    hasPermission: async () => false,
  } as never);

  await service.getGroup('user-1', 'group-1');

  assert.equal(prefetchPassed.length, 1);
  assert.equal(prefetchPassed[0], undefined);
});

test('advanceReadCursor only advances a member cursor to a message in the same group', async () => {
  const updates: unknown[] = [];
  const prismaService = {
    groupMember: {
      findUnique: async () => ({ lastReadEventSequence: 10n }),
      updateMany: async (args: unknown) => {
        updates.push(args);
        return { count: 1 };
      },
    },
    message: {
      findFirst: async () => ({ eventSequence: 42n }),
    },
  };
  const service = new GroupQueryService(
    prismaService as any,
    {} as GroupMembershipService,
    {} as GroupPresenter,
    { hasPermission: async () => false } as never,
  );

  const result = await service.advanceReadCursor('user-1', 'group-1', 42n);

  assert.deepEqual(result, {
    groupId: 'group-1',
    lastReadEventSequence: '42',
    changed: true,
  });
  assert.deepEqual(updates, [
    {
      where: {
        groupId: 'group-1',
        userId: 'user-1',
        OR: [{ lastReadEventSequence: null }, { lastReadEventSequence: { lt: 42n } }],
      },
      data: { lastReadEventSequence: 42n },
    },
  ]);
});

test('advanceReadCursor is a no-op when the cursor is already ahead', async () => {
  let updateCalls = 0;
  const prismaService = {
    groupMember: {
      findUnique: async () => ({ lastReadEventSequence: 50n }),
      updateMany: async () => {
        updateCalls += 1;
        return { count: 1 };
      },
    },
    message: {
      findFirst: async () => ({ eventSequence: 42n }),
    },
  };
  const service = new GroupQueryService(
    prismaService as any,
    {} as GroupMembershipService,
    {} as GroupPresenter,
    { hasPermission: async () => false } as never,
  );

  const result = await service.advanceReadCursor('user-1', 'group-1', 42n);

  assert.deepEqual(result, {
    groupId: 'group-1',
    lastReadEventSequence: '50',
    changed: false,
  });
  assert.equal(updateCalls, 0);
});

test('advanceReadCursor rejects values outside the PostgreSQL bigint range before querying', async () => {
  let membershipQueries = 0;
  const service = new GroupQueryService(
    {
      groupMember: {
        findUnique: async () => {
          membershipQueries += 1;
          return null;
        },
      },
    } as any,
    {} as GroupMembershipService,
    {} as GroupPresenter,
    { hasPermission: async () => false } as never,
  );

  await assert.rejects(
    () => service.advanceReadCursor('user-1', 'group-1', 9_223_372_036_854_775_808n),
    BadRequestException,
  );
  assert.equal(membershipQueries, 0);
});

test('listGroups excludes channels whose Server is hidden while keeping legacy unassigned groups', async () => {
  let capturedWhere: unknown = null;
  const service = new GroupQueryService(
    {
      group: {
        findMany: async ({ where }: { where: unknown }) => {
          capturedWhere = where;
          return [];
        },
      },
    } as any,
    {} as GroupMembershipService,
    {} as GroupPresenter,
    { hasPermission: async () => false } as never,
  );

  await service.listGroups('user-1', false);

  assert.deepEqual(capturedWhere, {
    isDM: false,
    members: { some: { userId: 'user-1' } },
    archivedAt: null,
    AND: [{ OR: [{ serverId: null }, { server: { hiddenAt: null, archivedAt: null } }] }],
  });
});

test('summary view selects a count and the current membership without member rows', async () => {
  let capturedSelect: any;
  let presented: any;
  const service = new GroupQueryService(
    {
      group: {
        findMany: async ({ select }: any) => {
          capturedSelect = select;
          return [
            {
              id: 'group-1',
              category: '研发',
              artifactsConfirmedByUserId: null,
              _count: { members: 3 },
              members: [{ role: 'MEMBER', notificationsMuted: false }],
            },
          ];
        },
      },
      category: { findMany: async () => [] },
      user: { findMany: async () => [] },
      groupMember: { findMany: async () => [] },
      $queryRaw: async () => [],
    } as any,
    {} as GroupMembershipService,
    {
      serializeGroup: async (group: any) => {
        presented = group;
        return { id: group.id };
      },
    } as unknown as GroupPresenter,
    { hasPermission: async () => false } as never,
  );

  await service.listGroups('user-1', false, 'summary');

  assert.equal(capturedSelect._count.select.members, true);
  assert.deepEqual(capturedSelect.members.where, { userId: 'user-1' });
  assert.deepEqual(presented.members, []);
  assert.equal(presented.memberCount, 3);
  assert.deepEqual(presented.currentUserMembership, {
    role: 'MEMBER',
    notificationsMuted: false,
  });
});

test('markGroupRead keeps channel and DM boundaries for observers', async () => {
  const service = new GroupQueryService(
    {
      groupMember: { findUnique: async () => null },
      group: {
        findUnique: async ({ where }: { where: { id: string } }) =>
          where.id === 'missing' ? null : { isDM: where.id === 'dm' },
      },
    } as never,
    {} as never,
    {} as never,
    { hasPermission: async (role: string, permission: string) =>
        role === 'ADMIN' && permission === 'view_all_groups' } as never,
  );
  await assert.rejects(service.markGroupRead('u', 'channel'), ForbiddenException);
  await assert.rejects(service.markGroupRead('u', 'dm', 'ADMIN'), ForbiddenException);
  await assert.rejects(service.markGroupRead('u', 'missing', 'ADMIN'), NotFoundException);
  assert.equal(await service.markGroupRead('u', 'channel', 'ADMIN'), false);
});

test('markGroupRead skips stale writes and respects concurrent cursor advances', async () => {
  let cursor: bigint | null = null;
  let target = 5n;
  let writes = 0;
  const service = new GroupQueryService(
    {
      groupMember: {
        findUnique: async () => ({ lastReadEventSequence: cursor }),
        updateMany: async (args: unknown) => {
          writes++;
          assert.deepEqual(args, {
            where: {
              groupId: 'g',
              userId: 'u',
              OR: [{ lastReadEventSequence: null }, { lastReadEventSequence: { lt: target } }],
            },
            data: { lastReadEventSequence: target },
          });
          return { count: writes === 1 ? 1 : 0 };
        },
      },
      message: { findFirst: async () => ({ eventSequence: target }) },
    } as never,
    {} as never,
    {} as never,
    {} as never,
  );
  assert.equal(await service.markGroupRead('u', 'g'), true);
  cursor = 5n;
  assert.equal(await service.markGroupRead('u', 'g'), false);
  target = 4n;
  assert.equal(await service.markGroupRead('u', 'g'), false);
  assert.equal(writes, 1);
  target = 6n;
  assert.equal(await service.markGroupRead('u', 'g'), false);
  assert.equal(writes, 2);
});
