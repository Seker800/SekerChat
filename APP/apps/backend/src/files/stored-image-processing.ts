import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ObjectStorageGateway } from './object-storage.gateway';

// Downloads are I/O-bound and can overlap; native decodes are memory-bound and
// stay serialized so one oversized image can still fit the 1 GiB container.
const DOWNLOAD_CONCURRENCY = 3;
let activeDownloads = 0;
const downloadWaiters: Array<() => void> = [];
let processTail: Promise<unknown> = Promise.resolve();

async function acquireDownloadSlot(): Promise<() => void> {
  if (activeDownloads < DOWNLOAD_CONCURRENCY) {
    activeDownloads += 1;
    return releaseDownloadSlot;
  }
  await new Promise<void>((resolve) => downloadWaiters.push(resolve));
  return releaseDownloadSlot;
}

function releaseDownloadSlot(): void {
  const next = downloadWaiters.shift();
  if (next) next();
  else activeDownloads -= 1;
}

function runSerialized<T>(task: () => Promise<T>): Promise<T> {
  const run = processTail.then(task);
  processTail = run.catch(() => undefined);
  return run;
}

async function withDownloadedImage<T>(
  storage: Pick<ObjectStorageGateway, 'get'>,
  key: string,
  process: (filename: string, sha256: string | null) => Promise<T>,
  options: { digest?: boolean } = {},
): Promise<T> {
  const release = await acquireDownloadSlot();
  let directory: string | null = null;
  let stream: Awaited<ReturnType<ObjectStorageGateway['get']>>['stream'] | undefined;
  try {
    directory = await mkdtemp(join(tmpdir(), 'sekerchat-image-'));
    const filename = join(directory, 'input');
    ({ stream } = await storage.get(key));
    let sha256: string | null = null;
    if (options.digest) {
      // Hash while the object streams to disk so callers that need both a
      // checksum and header metadata pay for one download, not two.
      const hash = createHash('sha256');
      const hasher = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          hash.update(chunk);
          callback(null, chunk);
        },
      });
      await pipeline(stream, hasher, createWriteStream(filename, { flags: 'wx', mode: 0o600 }));
      sha256 = hash.digest('hex');
    } else {
      await pipeline(stream, createWriteStream(filename, { flags: 'wx', mode: 0o600 }));
    }
    return await runSerialized(() => process(filename, sha256));
  } finally {
    stream?.destroy();
    if (directory) await rm(directory, { recursive: true, force: true });
    release();
  }
}

export function withStoredImage<T>(
  storage: Pick<ObjectStorageGateway, 'get'>,
  key: string,
  process: (filename: string) => Promise<T>,
): Promise<T> {
  return withDownloadedImage(storage, key, (filename) => process(filename));
}

/** One download that yields both the processed value and the object checksum. */
export function withStoredImageDigest<T>(
  storage: Pick<ObjectStorageGateway, 'get'>,
  key: string,
  process: (filename: string) => Promise<T>,
): Promise<{ value: T; sha256: string }> {
  return withDownloadedImage(
    storage,
    key,
    async (filename, sha256) => ({ value: await process(filename), sha256: sha256! }),
    { digest: true },
  );
}
