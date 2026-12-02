import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { of } from 'rxjs';
import type { ExecutionContext } from '@nestjs/common';
import { NetworkExitInterceptor, NETWORK_EXIT_HEADER } from './network-exit.interceptor';

function run(user: { sub?: string } | undefined, ip: string | undefined) {
  const headers = new Map<string, unknown>();
  const interceptor = new NetworkExitInterceptor();
  const context = {
    switchToHttp: () => ({
      getRequest: () => ({ user, ip }),
      getResponse: () => ({
        setHeader: (name: string, value: unknown) => headers.set(name, value),
      }),
    }),
  } as unknown as ExecutionContext;
  interceptor.intercept(context, { handle: () => of(null) });
  return headers;
}

test('publishes the resolved exit on every authenticated response', () => {
  const headers = run({ sub: 'user-1' }, '85.159.93.146');
  assert.equal(headers.get(NETWORK_EXIT_HEADER), '85.159.93.146|1');

  const local = run({ sub: 'user-1' }, '61.179.126.147');
  assert.equal(local.get(NETWORK_EXIT_HEADER), '61.179.126.147|0');
});

test('stays silent for anonymous requests and unusable addresses', () => {
  assert.equal(run(undefined, '85.159.93.146').size, 0);
  assert.equal(run({ sub: 'user-1' }, undefined).size, 0);
  assert.equal(run({ sub: 'user-1' }, 'not-an-ip').size, 0);
});
