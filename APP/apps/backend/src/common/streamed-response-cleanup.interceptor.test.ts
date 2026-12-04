import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { StreamableFile } from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';
import type { Response } from 'express';
import { StreamedResponseCleanupInterceptor } from './streamed-response-cleanup.interceptor';
import type { ExecutionContext, CallHandler } from '@nestjs/common';

function createContext(response: Partial<Response>) {
  return {
    switchToHttp: () => ({ getResponse: () => response }),
  } as unknown as ExecutionContext;
}

function registerCloseListener(response: Record<string, unknown>) {
  const listeners: Array<() => void> = [];
  response.once = (event: string, listener: () => void) => {
    if (event === 'close') listeners.push(listener);
    return response;
  };
  return () => listeners.forEach((listener) => listener());
}

test('destroys the object stream when the client disconnects mid-response', async () => {
  const stream = new PassThrough();
  const response: Record<string, unknown> = { writableEnded: false };
  const fireClose = registerCloseListener(response);

  const interceptor = new StreamedResponseCleanupInterceptor();
  await lastValueFrom(
    interceptor.intercept(createContext(response as Partial<Response>), {
      handle: () => of(new StreamableFile(stream)),
    } as CallHandler),
  );

  assert.equal(stream.destroyed, false);
  fireClose();
  assert.equal(stream.destroyed, true);
});

test('leaves a completed response alone', async () => {
  const stream = new PassThrough();
  const response: Record<string, unknown> = { writableEnded: true };
  const fireClose = registerCloseListener(response);

  const interceptor = new StreamedResponseCleanupInterceptor();
  await lastValueFrom(
    interceptor.intercept(createContext(response as Partial<Response>), {
      handle: () => of(new StreamableFile(stream)),
    } as CallHandler),
  );

  fireClose();
  assert.equal(stream.destroyed, false);
});

test('ignores handlers that do not stream a file', async () => {
  const response: Record<string, unknown> = { writableEnded: false };
  registerCloseListener(response);

  const interceptor = new StreamedResponseCleanupInterceptor();
  const value = await lastValueFrom(
    interceptor.intercept(createContext(response as Partial<Response>), {
      handle: () => of({ ok: true }),
    } as CallHandler),
  );

  assert.deepEqual(value, { ok: true });
});
