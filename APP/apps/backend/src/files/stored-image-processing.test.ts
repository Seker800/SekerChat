import assert from 'node:assert/strict';
import test from 'node:test';
import { Readable } from 'node:stream';
import { access, readFile } from 'node:fs/promises';
import { withStoredImage } from './stored-image-processing';

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('stored images clean temporary files and recover after a failed process', async () => {
  const paths: string[] = [];
  const storage = { get: async () => ({ stream: Readable.from(['image']) }) };
  const process = async (path: string) => {
    paths.push(path);
    assert.equal(await readFile(path, 'utf8'), 'image');
    return 'ok';
  };

  await assert.rejects(
    withStoredImage(storage as never, 'one', async (path) => {
      paths.push(path);
      throw new Error('decode failure');
    }),
  );
  assert.equal(await withStoredImage(storage as never, 'two', process), 'ok');
  for (const path of paths) await assert.rejects(access(path));
});

test('downloads overlap up to the limit while native processing stays serialized', async () => {
  let activeDownloads = 0;
  let maximumDownloads = 0;
  let activeProcessing = 0;
  let maximumProcessing = 0;
  const storage = {
    get: async () => {
      activeDownloads += 1;
      maximumDownloads = Math.max(maximumDownloads, activeDownloads);
      let finished = false;
      const stream = new Readable({
        read() {
          if (finished) return;
          finished = true;
          setTimeout(() => {
            activeDownloads -= 1;
            this.push(null);
          }, 20);
        },
      });
      return { stream };
    },
  };
  const process = async () => {
    activeProcessing += 1;
    maximumProcessing = Math.max(maximumProcessing, activeProcessing);
    await delay(5);
    activeProcessing -= 1;
    return 'ok';
  };

  const results = await Promise.all(
    [1, 2, 3, 4].map((value) => withStoredImage(storage as never, String(value), process)),
  );

  assert.deepEqual(results, ['ok', 'ok', 'ok', 'ok']);
  assert.equal(maximumProcessing, 1);
  assert.equal(maximumDownloads, 3);
});
