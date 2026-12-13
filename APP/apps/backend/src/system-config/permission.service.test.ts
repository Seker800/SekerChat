import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { ForbiddenException } from '@nestjs/common';
import { getDefaultRolePermissions, SYSTEM_PERMISSIONS } from '@sekerchat/shared';
import { PermissionConfigService } from './permission-config.service';
import { PermissionService } from './permission.service';

test('PermissionService checks configured role permissions and can throw a standard forbidden error', async () => {
  const service = new PermissionService({
    getRolePermissions: async () => ({
      MEMBER: ['create_group'],
      ADMIN: ['create_group', 'manage_artifacts'],
      SUPER_ADMIN: ['create_group', 'manage_artifacts'],
    }),
  } as never);

  assert.equal(await service.hasPermission('ADMIN', 'manage_artifacts'), true);
  assert.equal(await service.hasPermission('MEMBER', 'manage_artifacts'), false);
  await assert.rejects(
    () => service.assertPermission('MEMBER', 'manage_artifacts'),
    ForbiddenException,
  );
});

test('all built-in role and permission combinations honor grants and revocations', async () => {
  let raw: string | null = null;
  const config = new PermissionConfigService({
    getValue: async () => raw,
    upsert: async (_key: string, value: string) => { raw = value; },
  } as never);
  const service = new PermissionService(config);
  const defaults = getDefaultRolePermissions();
  const roles = ['MEMBER', 'CLI_BOT', 'ADMIN', 'SUPER_ADMIN'];
  for (const role of roles) {
    for (const action of SYSTEM_PERMISSIONS) {
      assert.equal(await service.hasPermission(role, action), defaults[role].includes(action));
    }
  }
  for (const granted of [true, false]) {
    const rolePermissions = Object.fromEntries(roles.map((role) => [role, granted ? [...SYSTEM_PERMISSIONS] : []]));
    await config.updateFromDto({ rolePermissions });
    for (const role of roles) {
      for (const action of SYSTEM_PERMISSIONS) {
        if (granted || role === 'SUPER_ADMIN') await service.assertPermission(role, action);
        else await assert.rejects(service.assertPermission(role, action), ForbiddenException);
      }
    }
  }
});

test('an earlier permission read cannot restore a revoked grant', async () => {
  let reads = 0;
  let finish!: (raw: string) => void;
  const delayed = new Promise<string>((resolve) => { finish = resolve; });
  const config = new PermissionConfigService({
    getValue: async () => ++reads === 1 ? delayed : '{"ADMIN":[]}',
    upsert: async () => {},
  } as never);
  const service = new PermissionService(config);
  const waiting = Array.from({ length: 32 }, () => service.hasPermission('ADMIN', 'manage_artifacts'));
  assert.equal(reads, 1);
  await config.updateFromDto({ rolePermissions: { ADMIN: [] } });
  finish('{"ADMIN":["manage_artifacts"]}');
  assert.ok((await Promise.all(waiting)).every((allowed) => !allowed));
  assert.equal(await service.hasPermission('ADMIN', 'manage_artifacts'), false);
  assert.equal(reads, 2);
});

test('a failed permission lookup does not poison later reads', async () => {
  let reads = 0;
  const config = new PermissionConfigService({
    getValue: async () => {
      if (++reads === 1) throw new Error('offline');
      return '{"ADMIN":[]}';
    },
  } as never);
  await assert.rejects(config.getRolePermissions(), /offline/);
  assert.deepEqual((await config.getRolePermissions()).ADMIN, []);
});
