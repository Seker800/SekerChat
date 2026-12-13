import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { GroupAudienceResolver } from './group-audience-resolver.service';
import type { PrismaService } from '../prisma/prisma.service';

const url = process.env.TEST_DATABASE_URL;
test('parallel broadcasts share a member read under pool pressure', { skip: !url }, async () => {
  assert.ok(url);
  const target = new URL(url);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(target.hostname));
  target.searchParams.set('connection_limit', '4');
  target.searchParams.set('pool_timeout', '5');
  const db = new PrismaClient({
    datasourceUrl: target.href,
    log: [{ emit: 'event', level: 'query' }],
  });
  let lookups = 0;
  db.$on('query', ({ query }) => {
    if (query.includes('"GroupMember"')) lookups++;
  });
  try {
    await db.$connect();
    const resolver = new GroupAudienceResolver(db as PrismaService);
    const group = randomUUID();
    const busy = Array.from({ length: 64 }, () =>
      db.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid FROM pg_sleep(0.01)`.then(
        ([row]) => row.pid,
      ),
    );
    const broadcasts = Array.from({ length: 128 }, () => resolver.resolve(group));
    const [pids, recipients] = await Promise.all([Promise.all(busy), Promise.all(broadcasts)]);
    assert.equal(new Set(pids).size, 4);
    assert.ok(recipients.every((set) => set.size === 0));
    assert.equal(lookups, 1);
    resolver.invalidate(group);
    await resolver.resolve(group);
    assert.equal(lookups, 2);
  } finally {
    await db.$disconnect();
  }
});
