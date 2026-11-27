import { strict as assert } from 'node:assert';
import { UserRole } from '@prisma/client';
import { test } from 'node:test';
import {
  APP_CLIENT_TYPE,
  REMINDER_CLIENT_TYPE,
  ReminderDeviceAuthService,
} from './reminder-device-auth.service';

/**
 * The app and the desktop reminder share one device-credential table. These tests pin the
 * `clientType` split so revoking a phone can never revoke a desktop reminder.
 */
function createHarness() {
  const recorded: Array<{ op: string; args: any }> = [];

  const prisma: any = {
    reminderDeviceToken: {
      updateMany: async (args: any) => {
        recorded.push({ op: 'updateMany', args });
        return { count: 1 };
      },
      create: async (args: any) => {
        recorded.push({ op: 'create', args });
        return { id: 'device-new', ...args.data };
      },
      findMany: async (args: any) => {
        recorded.push({ op: 'findMany', args });
        return [];
      },
      findFirst: async (args: any) => {
        recorded.push({ op: 'findFirst', args });
        return { deviceName: 'phone' };
      },
    },
    $transaction: async (fn: (tx: any) => Promise<unknown>) => fn(prisma),
  };

  const emailCodeAuth: any = {
    consumeEmailCode: async () => ({
      id: 'user-1',
      email: 'member@example.com',
      displayName: 'Member',
      role: 'MEMBER',
    }),
  };

  const service = new ReminderDeviceAuthService(prisma, emailCodeAuth);
  return { service, recorded };
}

const knownUser = {
  id: 'user-1',
  email: 'member@example.com',
  displayName: 'Member',
  role: UserRole.MEMBER,
};

test('app device tokens are created with the app client type', async () => {
  const { service, recorded } = createHarness();

  const session = await service.createReminderDeviceToken(
    'user-1',
    'Pixel',
    knownUser,
    APP_CLIENT_TYPE,
  );

  assert.equal(session.deviceName, 'Pixel');
  assert.ok(session.deviceToken.length > 20);

  const update = recorded.find((entry) => entry.op === 'updateMany');
  assert.equal(update?.args.where.clientType, APP_CLIENT_TYPE);
  assert.equal(update?.args.where.deviceName, 'Pixel');

  const create = recorded.find((entry) => entry.op === 'create');
  assert.equal(create?.args.data.clientType, APP_CLIENT_TYPE);
});

test('reminder device tokens keep the reminder client type by default', async () => {
  const { service, recorded } = createHarness();

  await service.createReminderDeviceToken('user-1', 'desktop', knownUser);

  const update = recorded.find((entry) => entry.op === 'updateMany');
  assert.equal(update?.args.where.clientType, REMINDER_CLIENT_TYPE);

  const create = recorded.find((entry) => entry.op === 'create');
  assert.equal(create?.args.data.clientType, REMINDER_CLIENT_TYPE);
});

test('device listings are filtered by client type', async () => {
  const { service, recorded } = createHarness();

  await service.listDevices('user-1');
  await service.listDevices('user-1', APP_CLIENT_TYPE);

  const queries = recorded.filter((entry) => entry.op === 'findMany');
  assert.equal(queries[0]?.args.where.clientType, REMINDER_CLIENT_TYPE);
  assert.equal(queries[1]?.args.where.clientType, APP_CLIENT_TYPE);
});

test('revoking an app device is scoped to the app client type', async () => {
  const { service, recorded } = createHarness();

  await service.revokeDevice('user-1', 'device-1');

  const revoke = recorded.find((entry) => entry.op === 'updateMany');
  assert.equal(revoke?.args.where.clientType, REMINDER_CLIENT_TYPE);
  assert.equal(revoke?.args.where.userId, 'user-1');
});
