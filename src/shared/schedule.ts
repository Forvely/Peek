// When blocking applies, set on the options page. Outside it Peek blocks nothing.
// Days use Date.getDay() numbers (0 = Sunday). No hour ranges means all day.
export const SCHEDULE_KEY = 'schedule';

export interface HourRange {
  start: string; // "HH:MM", 24-hour
  end: string;
}
export interface Schedule {
  days: number[];
  ranges: HourRange[];
}

export const DEFAULT_SCHEDULE: Schedule = {
  days: [0, 1, 2, 3, 4, 5, 6],
  ranges: [],
};

const isTime = (value: unknown): value is string =>
  typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

export function readSchedule(value: unknown): Schedule {
  if (!value || typeof value !== 'object')
    return structuredClone(DEFAULT_SCHEDULE);
  const { days, ranges } = value as Partial<Schedule>;
  return {
    days: Array.isArray(days)
      ? [...new Set(days)].filter(
          (day): day is number => Number.isInteger(day) && day >= 0 && day <= 6,
        )
      : [...DEFAULT_SCHEDULE.days],
    ranges: Array.isArray(ranges)
      ? ranges.filter(
          (range): range is HourRange =>
            isTime(range?.start) &&
            isTime(range?.end) &&
            range.start !== range.end,
        )
      : [],
  };
}

// shortcut: a range past midnight (22:00–02:00) checks today's day for its early hours too; track the start day if that matters.
export function isBlockingTime(schedule: Schedule, now: Date): boolean {
  if (!schedule.days.includes(now.getDay())) return false;
  if (!schedule.ranges.length) return true;
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return schedule.ranges.some(({ start, end }) =>
    start < end ? time >= start && time < end : time >= start || time < end,
  );
}
