import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ForbiddenException } from '@nestjs/common';
import { assertReadableGroupMembership } from './group-access';
import { hasSystemPermission } from '@sekerchat/shared';

for (const canReadAllNonDmGroups of [false, true]) {
  for (const isDM of [false, true]) {
    test(`group read boundary: canReadAll=${canReadAllNonDmGroups}, DM=${isDM}`, async () => {
      const prisma = { group: { findFirst: async () => null, findUnique: async () => ({ id: 'group', isDM }) } };
      const read = () => assertReadableGroupMembership(
        prisma as never,
        { warn: () => {} } as never,
        'user',
        'group',
        'denied',
        canReadAllNonDmGroups,
      );
      if (canReadAllNonDmGroups && !isDM) assert.equal((await read()).id, 'group');
      else await assert.rejects(read, ForbiddenException);
    });
  }
}
test('a participant can read a DM while missing groups and missing permissions remain denied', async () => {
  const prisma = { group: { findFirst: async () => ({ id: 'dm' }) } };
  assert.equal((await assertReadableGroupMembership(prisma as never, {} as never, 'member', 'dm', 'denied')).id, 'dm');
  assert.equal(hasSystemPermission(null, 'MEMBER', 'manage_system_config'), false);
  assert.equal(hasSystemPermission({}, 'ADMIN', 'manage_system_config'), false);
  assert.equal(hasSystemPermission({ MEMBER: ['manage_system_config'] }, 'MEMBER', 'manage_system_config'), true);
  assert.equal(hasSystemPermission(null, 'SUPER_ADMIN', 'manage_system_config'), true);
});

test('archive restrictions apply to both membership and directory reads', async () => {
  for (const canViewArchived of [false, true]) {
    const filters: Record<string, unknown>[] = [];
    const record = async ({ where }: { where: Record<string, unknown> }) => {
      filters.push(where);
      return null;
    };
    await assert.rejects(assertReadableGroupMembership(
      { group: { findFirst: record, findUnique: record } } as never,
      { warn: () => {} } as never, 'viewer', 'channel', 'denied', true, canViewArchived,
    ), ForbiddenException);
    assert.equal(filters.length, 2);
    for (const filter of filters) {
      assert.equal('archivedAt' in filter, !canViewArchived);
      assert.equal('OR' in filter, !canViewArchived);
    }
  }
});
