import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const script = fileURLToPath(new URL('./smoke-groups.mjs', import.meta.url));

async function fixture(t, detail = 'group') {
  const calls = [];
  const server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    calls.push([request.url, body ? JSON.parse(body) : request.headers.authorization]);
    if (request.url.startsWith('/api/auth/')) {
      response.end(JSON.stringify({ accessToken: 'fixture', user: { id: 'u' } }));
    } else if (request.url === '/api/groups') {
      response.end(JSON.stringify([{ id: 'group' }]));
    } else {
      response.end(JSON.stringify({ id: detail }));
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const env = {
    SMOKE_API_BASE_URL: `http://127.0.0.1:${server.address().port}/api`,
    SMOKE_GROUPS_EMAIL: 'local@example.com',
  };
  return { calls, check: (vars) => run(process.execPath, [script], { env: { ...env, ...vars } }) };
}

test('password smoke checks both the channel list and detail without printing secrets', async (t) => {
  const { calls, check } = await fixture(t);
  const { stdout } = await check({ SMOKE_GROUPS_PASSWORD: 'local-test' });
  assert.deepEqual(calls, [
    ['/api/auth/token/login', { email: 'local@example.com', password: 'local-test' }],
    ['/api/groups', 'Bearer fixture'],
    ['/api/groups/group', 'Bearer fixture'],
  ]);
  assert.equal(JSON.parse(stdout).firstGroupId, 'group');
  assert.doesNotMatch(stdout, /local-test|fixture/);
});

test('a supplied code is verified directly and mismatched channel details fail', async (t) => {
  const { calls, check } = await fixture(t, 'another');
  await assert.rejects(
    check({ SMOKE_EMAIL_CODE: '123456', SMOKE_GROUPS_PASSWORD: 'unused' }),
    /did not match/,
  );
  assert.deepEqual(calls[0], [
    '/api/auth/token/verify-code',
    { email: 'local@example.com', code: '123456' },
  ]);
});

test('missing credentials fail before requesting a code', async (t) => {
  const { calls, check } = await fixture(t);
  await assert.rejects(check({}), /SMOKE_GROUPS_PASSWORD/);
  assert.deepEqual(calls, []);
});
