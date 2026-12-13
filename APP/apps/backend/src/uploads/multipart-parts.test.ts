import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { assertPartSize } from './multipart-parts';
import { UPLOAD_PART_SIZE_BYTES as part } from './upload-limits';

test('part length follows the session including exact boundaries and short final parts', () => {
  const size = BigInt(part + 1);
  assertPartSize(size, 1, part);
  assertPartSize(size, 2, 1);
  assertPartSize(BigInt(2 * part), 2, part);
  for (const index of [0, -1, 1.5, 10001, NaN]) {
    assert.throws(() => assertPartSize(size, index, part), /分片序号/);
  }
  assert.throws(() => assertPartSize(size, 1, 1), /分片大小/);
  assert.throws(() => assertPartSize(size, 2, part), /分片大小/);
});
