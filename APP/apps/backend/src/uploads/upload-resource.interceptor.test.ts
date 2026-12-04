import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lastValueFrom, of, Subject } from 'rxjs';
import { UploadResourceInterceptor } from './upload-resource.interceptor';

function createContext(name = 'initiateUpload') {
  const closeListeners: Array<() => void> = [];
  const response = {
    once(event: string, listener: () => void) {
      if (event === 'close') closeListeners.push(listener);
      return response;
    },
  };
  const context = {
    getHandler: () => ({ name }),
    switchToHttp: () => ({
      getRequest: () => ({ user: { sub: 'user' }, body: { size: 1 } }),
      getResponse: () => response,
    }),
  } as never;
  return { context, fireClose: () => closeListeners.forEach((listener) => listener()) };
}

test('upload admission rejects excessive durable sessions before starting storage work', async () => {
  const interceptor = new UploadResourceInterceptor({
    uploadSession: { aggregate: async () => ({ _count: 8, _sum: { size: 1n } }) },
  } as never);
  let called = false;
  await assert.rejects(
    () =>
      lastValueFrom(
        interceptor.intercept(createContext().context, {
          handle: () => {
            called = true;
            return of('ok');
          },
        }),
      ),
    /上传会话/,
  );
  assert.equal(called, false);
});

test('finalization permits are bounded and released on unsubscribe', async () => {
  const interceptor = new UploadResourceInterceptor({} as never);
  const first = new Subject();
  const second = new Subject();
  const firstSubscription = interceptor
    .intercept(createContext('completeUpload').context, { handle: () => first })
    .subscribe();
  const secondSubscription = interceptor
    .intercept(createContext('completeUpload').context, { handle: () => second })
    .subscribe();
  await assert.rejects(
    () =>
      lastValueFrom(
        interceptor.intercept(createContext('completeUpload').context, { handle: () => of('unexpected') }),
      ),
    /繁忙/,
  );
  firstSubscription.unsubscribe();
  secondSubscription.unsubscribe();
  assert.equal(
    await lastValueFrom(
      interceptor.intercept(createContext('completeUpload').context, { handle: () => of('ok') }),
    ),
    'ok',
  );
});

test('a client that disconnects before the handler settles frees its permit', async () => {
  const interceptor = new UploadResourceInterceptor({
    uploadSession: { aggregate: async () => ({ _count: 0, _sum: { size: null } }) },
  } as never);
  const held = createContext();
  const heldSecond = createContext();
  const pending = new Subject();
  const pendingSecond = new Subject();
  const subscription = interceptor
    .intercept(held.context, { handle: () => pending })
    .subscribe();
  const secondSubscription = interceptor
    .intercept(heldSecond.context, { handle: () => pendingSecond })
    .subscribe();

  await assert.rejects(
    () =>
      lastValueFrom(
        interceptor.intercept(createContext().context, { handle: () => of('unexpected') }),
      ),
    /繁忙/,
  );

  held.fireClose();
  heldSecond.fireClose();

  assert.equal(
    await lastValueFrom(interceptor.intercept(createContext().context, { handle: () => of('ok') })),
    'ok',
  );
  subscription.unsubscribe();
  secondSubscription.unsubscribe();
});

test('upload admission accepts an empty budget and rejects excessive reserved bytes', async () => {
  const accepted = new UploadResourceInterceptor({
    uploadSession: { aggregate: async () => ({ _count: 0, _sum: { size: null } }) },
  } as never);
  assert.equal(
    await lastValueFrom(accepted.intercept(createContext().context, { handle: () => of('ok') })),
    'ok',
  );
  const full = new UploadResourceInterceptor({
    uploadSession: { aggregate: async () => ({ _count: 1, _sum: { size: 21n * 1024n ** 3n } }) },
  } as never);
  await assert.rejects(
    () => lastValueFrom(full.intercept(createContext().context, { handle: () => of('unexpected') })),
    /预留容量/,
  );
  assert.equal(
    await lastValueFrom(
      accepted.intercept(createContext('getUploadedParts').context, { handle: () => of('read') }),
    ),
    'read',
  );
});
