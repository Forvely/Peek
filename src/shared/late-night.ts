// Late-night reminder: between these hours the block page says to drink some
// water and go to bed. On by default; set in the timer card's Advanced settings.
export const LATE_NIGHT_KEY = 'lateNight';

export interface LateNight {
  on: boolean;
  start: string; // "HH:MM", 24-hour
  end: string;
}

export const DEFAULT_LATE_NIGHT: LateNight = {
  on: true,
  start: '23:00',
  end: '05:00',
};

const isTime = (value: unknown): value is string =>
  typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

export function readLateNight(value: unknown): LateNight {
  if (!value || typeof value !== 'object') return { ...DEFAULT_LATE_NIGHT };
  const { on, start, end } = value as Partial<LateNight>;
  const hours =
    isTime(start) && isTime(end) && start !== end
      ? { start, end }
      : { start: DEFAULT_LATE_NIGHT.start, end: DEFAULT_LATE_NIGHT.end };
  return { on: typeof on === 'boolean' ? on : DEFAULT_LATE_NIGHT.on, ...hours };
}

// The hours may run past midnight (23:00–05:00); the end is not included.
export function isLateNight(settings: LateNight, now: Date): boolean {
  if (!settings.on) return false;
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const { start, end } = settings;
  return start < end
    ? time >= start && time < end
    : time >= start || time < end;
}
