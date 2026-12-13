// Deterministic, in-memory fixtures. No credentials, DB writes or network access.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { receiveCreatedMessage } from '../apps/frontend-react/src/lib/message-timeline.ts';
const require = createRequire(import.meta.url);
require('ts-node').register({
  project: 'apps/backend/tsconfig.json',
  transpileOnly: true,
  compilerOptions: { rootDir: process.cwd() },
});
const { AttendanceService } = require('../apps/backend/src/attendance/attendance.service.ts');

function measure(name, run) {
  for (let i = 0; i < 5; i++) run();
  const samples = Array.from({ length: 51 }, () => {
    const start = performance.now();
    run();
    return performance.now() - start;
  }).sort((a, b) => a - b);
  console.log(name, { medianMs: samples[25].toFixed(3), p95Ms: samples[48].toFixed(3) });
}

const attendance = Object.create(AttendanceService.prototype);
measure('calendar 2026', () => {
  const count = attendance.countMatchingWorkDaysInclusive(
    '2026-01-01',
    '2026-12-31',
    'Asia/Shanghai',
    [1, 2, 3, 4, 5],
  );
  assert.equal(count, 248);
});

const message = (n) => ({ id: String(n), groupId: 'sample', eventSequence: String(n) });
const page = { groupId: 'sample', items: Array.from({ length: 10000 }, (_, i) => message(i + 1)) };
measure('append to 10000 messages', () => {
  const updated = receiveCreatedMessage(page, page.groupId, message(10001));
  assert.equal(updated.items.length, 10001);
  assert.equal(updated.items.at(-1).id, '10001');
});

// Check algorithmic work independently of host speed or concurrent builds.
let sequenceReads = 0;
const instrumented = page.items.map(({ id, groupId, eventSequence }) => ({
  id,
  groupId,
  get eventSequence() {
    sequenceReads++;
    return eventSequence;
  },
}));
const appended = receiveCreatedMessage({ ...page, items: instrumented }, page.groupId, message(10001));
assert.equal(appended.items.length, 10001);
assert.ok(sequenceReads < 10, 'ordered append must not compare the entire history');
