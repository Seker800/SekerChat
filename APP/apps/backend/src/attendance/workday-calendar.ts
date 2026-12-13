const HOLIDAY_OVERRIDES: Record<number, { offDays: string[]; makeupWorkDays: string[] }> = {
  2025: {
    offDays: [
      '2025-01-01',
      '2025-01-28',
      '2025-01-29',
      '2025-01-30',
      '2025-01-31',
      '2025-02-01',
      '2025-02-02',
      '2025-02-03',
      '2025-02-04',
      '2025-04-04',
      '2025-04-05',
      '2025-04-06',
      '2025-05-01',
      '2025-05-02',
      '2025-05-03',
      '2025-05-04',
      '2025-05-05',
      '2025-05-31',
      '2025-06-01',
      '2025-06-02',
      '2025-10-01',
      '2025-10-02',
      '2025-10-03',
      '2025-10-04',
      '2025-10-05',
      '2025-10-06',
      '2025-10-07',
      '2025-10-08',
    ],
    makeupWorkDays: [
      '2025-01-26',
      '2025-02-08',
      '2025-04-27',
      '2025-09-28',
      '2025-10-11',
    ],
  },
  2026: {
    offDays: [
      '2026-01-01',
      '2026-01-02',
      '2026-01-03',
      '2026-02-15',
      '2026-02-16',
      '2026-02-17',
      '2026-02-18',
      '2026-02-19',
      '2026-02-20',
      '2026-02-21',
      '2026-02-22',
      '2026-02-23',
      '2026-04-04',
      '2026-04-05',
      '2026-04-06',
      '2026-05-01',
      '2026-05-02',
      '2026-05-03',
      '2026-05-04',
      '2026-05-05',
      '2026-06-19',
      '2026-06-20',
      '2026-06-21',
      '2026-09-25',
      '2026-09-26',
      '2026-09-27',
      '2026-10-01',
      '2026-10-02',
      '2026-10-03',
      '2026-10-04',
      '2026-10-05',
      '2026-10-06',
      '2026-10-07',
    ],
    makeupWorkDays: [
      '2026-01-04',
      '2026-02-14',
      '2026-02-28',
      '2026-05-09',
      '2026-09-20',
      '2026-10-10',
    ],
  },
};

export function isCalendarWorkday(
  dateKey: string,
  weekday: number,
  fallbackWorkDays: number[],
): boolean {
  const year = Number.parseInt(dateKey.slice(0, 4), 10);
  const overrides = HOLIDAY_OVERRIDES[year];

  if (overrides?.makeupWorkDays.includes(dateKey)) {
    return true;
  }

  if (overrides?.offDays.includes(dateKey)) {
    return false;
  }

  return fallbackWorkDays.includes(weekday);
}

// Local date keys already encode the caller's timezone. Count whole weeks, then
// correct only the exceptional dates within the interval (including makeup weekends).
export function countCalendarWorkdays(start: string, end: string, weekdays: number[]): number {
  if (start > end) return 0;
  const first = new Date(start);
  const days = (Date.parse(end) - first.getTime()) / 86_400_000 + 1;
  const scheduled = new Set(weekdays.filter((day) => Number.isInteger(day) && day >= 0 && day < 7));
  let count = Math.floor(days / 7) * scheduled.size;
  for (let i = 0; i < days % 7; i++) {
    if (scheduled.has((first.getUTCDay() + i) % 7)) count++;
  }
  for (const { offDays, makeupWorkDays } of Object.values(HOLIDAY_OVERRIDES)) {
    for (const day of offDays) {
      if (day >= start && day <= end && scheduled.has(new Date(day).getUTCDay())) count--;
    }
    for (const day of makeupWorkDays) {
      if (day >= start && day <= end && !scheduled.has(new Date(day).getUTCDay())) count++;
    }
  }
  return count;
}
