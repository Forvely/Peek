// Forced wait: the block page holds Continue back for a countdown that can grow
// with each use of Continue today. Set on the options page.
export const FORCED_WAIT_KEY = 'forcedWait';
// Continue uses so far today: { day: 'YYYY-MM-DD', count }.
export const WAIT_USES_KEY = 'forcedWaitUses';

export type WaitGrowth = '0' | '+10' | '+30' | 'x2';
export interface ForcedWait {
  on: boolean;
  start: number; // seconds
  grow: WaitGrowth;
}

const STARTS = [5, 10, 30, 60];
const GROWTHS: WaitGrowth[] = ['0', '+10', '+30', 'x2'];
// Off by default, so updating doesn't add a wait nobody asked for.
export const DEFAULT_FORCED_WAIT: ForcedWait = {
  on: false,
  start: 10,
  grow: '+10',
};

export function readForcedWait(value: unknown): ForcedWait {
  const v = (value ?? {}) as Partial<ForcedWait>;
  return {
    on: v.on === true,
    start: STARTS.includes(v.start as number)
      ? (v.start as number)
      : DEFAULT_FORCED_WAIT.start,
    grow: GROWTHS.includes(v.grow as WaitGrowth)
      ? (v.grow as WaitGrowth)
      : DEFAULT_FORCED_WAIT.grow,
  };
}

// Seconds to wait before the use with this index today (0 = first).
export function waitSeconds(settings: ForcedWait, uses: number): number {
  if (settings.grow === 'x2') return settings.start * 2 ** uses;
  return settings.start + Number(settings.grow) * uses;
}

export function today(now = new Date()): string {
  return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
}

// Uses of Continue so far today; yesterday's count doesn't carry over.
export function readUsesToday(value: unknown, day = today()): number {
  const v = value as { day?: unknown; count?: unknown } | undefined;
  return v?.day === day && typeof v.count === 'number' && v.count > 0
    ? v.count
    : 0;
}
