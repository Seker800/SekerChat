import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Readable } from 'node:stream';
import { validateObjectMime } from './upload-mime';

test('a storage read failure must reach the retry path', async () => {
  await assert.rejects(
    validateObjectMime(
      {
        getStreamFromS3: async () => {
          throw new Error('unavailable');
        },
      },
      'key',
      'image/png',
    ),
    /unavailable/,
  );
});

test('header validation stops consuming after 512 bytes even when storage ignores ranges', async () => {
  let read = 0;
  const stream = Readable.from(
    (function* () {
      for (let i = 0; i < 1000; i++) {
        read++;
        yield Buffer.alloc(512);
      }
    })(),
  );
  await validateObjectMime(
    {
      getStreamFromS3: async (_key: string, range?: string) => {
        assert.equal(range, 'bytes=0-511');
        return { stream } as never;
      },
    },
    'key',
    'application/octet-stream',
  );
  assert.ok(read <= 2);
  assert.equal(stream.destroyed, true);
});
