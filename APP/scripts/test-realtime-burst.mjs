import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { setImmediate } from 'node:timers/promises';

const require = createRequire(new URL('../apps/backend/package.json', import.meta.url));
require('ts-node').register({
  project: 'apps/backend/tsconfig.json',
  transpileOnly: true,
  compilerOptions: { rootDir: process.cwd() },
});
const { WebSocketServer } = require('ws');
const { ConnectionRegistry } = require('./src/realtime/connection-registry.service');
const { GroupAudienceResolver } = require('./src/realtime/group-audience-resolver.service');
const { RealtimeEventPublisher } = require('./src/realtime/realtime-event-publisher.service');

const devices = new Map([
  ['browser', 'alice'],
  ['phone', 'alice'],
  ['slow', 'alice'],
  ['muted', 'bob'],
  ['outsider', 'carol'],
]);
const count = 10000;
const registry = new ConnectionRegistry();
// Only the membership store is synthetic. Use the real audience and delivery logic.
const audience = new GroupAudienceResolver({
  groupMember: {
    findMany: async ({ where }) =>
      where.notificationsMuted === false
        ? [{ userId: 'alice' }]
        : [{ userId: 'alice' }, { userId: 'bob' }],
  },
});
const publisher = new RealtimeEventPublisher(registry, audience);
async function broadcast() {
  const base = { eventVersion: 1, groupId: 'sample', occurredAt: new Date().toISOString() };
  for (let n = 1; n <= count; n++) {
    await publisher.publishToGroup('sample', {
      ...base,
      eventId: String(n),
      type: 'message.created.v1',
      payload: {
        id: String(n),
        groupId: 'sample',
        type: 'text',
        senderId: 'bob',
        mentionedUserIds: [],
      },
    });
    if (n % 250 === 0) await setImmediate();
  }
  publisher.publishToAll({
    ...base,
    eventId: 'end',
    type: 'task.updated.v1',
    payload: { id: 'end' },
  });
}

const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
await once(server, 'listening');
const child = spawn('./gradlew', [':core:realtime:testRealtimeBurst'], {
  cwd: 'android',
  stdio: 'inherit',
  env: {
    ...process.env,
    REALTIME_TEST_PORT: String(server.address().port),
    REALTIME_TEST_COUNT: String(count),
  },
});
server.on('connection', (socket, request) => {
  const device = new URL(request.url, 'http://127.0.0.1').searchParams.get('ticket');
  const userId = devices.get(device);
  if (!userId) return socket.close();
  registry.add(socket, { userId, authKind: device === 'browser' ? 'browser' : 'reminder' });
  socket.on('close', () => registry.remove(socket));
  if (registry.clients.size === devices.size) {
    broadcast().catch((error) => {
      console.error(error);
      child.kill();
    });
  }
});
try {
  const [code] = await once(child, 'exit');
  process.exitCode = code ?? 1;
} finally {
  for (const socket of server.clients) socket.terminate();
  server.close();
}
