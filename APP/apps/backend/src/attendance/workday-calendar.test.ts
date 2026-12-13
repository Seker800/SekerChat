import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countCalendarWorkdays, isCalendarWorkday } from './workday-calendar';
import { shiftDateKey, weekdayForDateKey } from './attendance.utils';

test('calendar ranges agree with daily rules across leap years, holidays and makeup weekends', () => {
  for (const schedule of [[], [1, 2, 3, 4, 5], [0, 6, 6], [1, 3, 5, 7]]) {
    for (const start of ['2024-02-29', '2025-01-26', '2025-12-31', '2026-02-14']) {
      let expected = 0;
      assert.equal(countCalendarWorkdays(start, shiftDateKey(start, -1), schedule), 0);
      for (let i = 0; i < 450; i++) {
        const end = shiftDateKey(start, i);
        if (isCalendarWorkday(end, weekdayForDateKey(end), schedule)) expected++;
        assert.equal(countCalendarWorkdays(start, end, schedule), expected);
      }
    }
  }
});
