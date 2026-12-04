import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { DriveQuotaExceededException, DriveQuotaService } from './drive-quota.service';

function createService(options: { used: bigint; quota: bigint | null; configuredQuota?: bigint }) {
  const prisma = {
    user: {
      findUnique: async () => ({ driveQuotaBytes: options.quota }),
    },
    driveEntry: {
      aggregate: async () => ({ _sum: { size: options.used } }),
    },
  };
  const config = {
    getDriveQuotaBytes: async () => options.configuredQuota ?? 10n * 1024n * 1024n,
  };
  return new DriveQuotaService(prisma as never, config as never);
}

test('assertCanAdd admits exactly the remaining space and rejects one byte more', async () => {
  const service = createService({ used: 6n, quota: 10n });
  await service.assertCanAdd('user-1', 4n);
  await assert.rejects(service.assertCanAdd('user-1', 5n), DriveQuotaExceededException);
});

test('getQuotaBytes falls back to the system default when no override exists', async () => {
  const service = createService({ used: 0n, quota: null, configuredQuota: 2048n });
  assert.equal(await service.getQuotaBytes('user-1'), 2048n);
});

test('transactional admission compares the sum inside the transaction', async () => {
  let locked = false;
  const transaction = {
    $queryRaw: async () => {
      locked = true;
      return [{ total: '9' }];
    },
  };
  const service = new DriveQuotaService(
    { user: { findUnique: async () => ({ driveQuotaBytes: 10n }) } } as never,
    { getDriveQuotaBytes: async () => 10n } as never,
  );
  await service.assertCanAddInTransaction(transaction as never, 'user-1', 1n);
  assert.equal(locked, true);
  await assert.rejects(
    service.assertCanAddInTransaction(transaction as never, 'user-1', 2n),
    DriveQuotaExceededException,
  );
});
