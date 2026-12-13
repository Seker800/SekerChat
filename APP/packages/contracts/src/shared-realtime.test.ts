import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { parseRealtimeEvent } from './index';

const cases: { valid: boolean; event: unknown }[] = JSON.parse(
  readFileSync(join(__dirname, '../fixtures/realtime.json'), 'utf8'),
);

it.each(cases)('matches the Android contract for event %#', ({ valid, event }) => {
  expect(parseRealtimeEvent(event).success).toBe(valid);
});
