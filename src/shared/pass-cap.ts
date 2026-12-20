import { today } from './forced-wait';

// Daily pass cap: `count` uses of Continue a day, shared by all blocked sites.
// Set on the options page.
export const PASS_CAP_KEY = 'passCap';
// Uses of Continue so far today, across all sites: { day, count }.
export const PASS_USES_KEY = 'passCapUses';

export const MIN_PASSES = 1;
export const MAX_PASSES = 10;
export interface PassCap {
  on: boolean;
  count: number;
}
// Off by default, so updating doesn't cap anyone who didn't ask for it.
export const DEFAULT_PASS_CAP: PassCap = { on: false, count: 3 };

export function readPassCap(value: unknown): PassCap {
  const v = (value ?? {}) as Partial<PassCap>;
  return {
    on: v.on === true,
    count:
      Number.isInteger(v.count) &&
      v.count! >= MIN_PASSES &&
      v.count! <= MAX_PASSES
        ? v.count!
        : DEFAULT_PASS_CAP.count,
  };
}

// Today's uses; yesterday's count doesn't carry over.
export function readPassUses(value: unknown, day = today()): number {
  const v = value as { day?: unknown; count?: unknown; sites?: unknown };
  if (v?.day !== day) return 0;
  if (typeof v.count === 'number') return v.count;
  // Older versions counted per site; add those up so today's total holds.
  return v.sites && typeof v.sites === 'object'
    ? Object.values(v.sites).reduce<number>(
        (sum, n) => sum + (typeof n === 'number' ? n : 0),
        0,
      )
    : 0;
}

// Passes left today, or null when the cap is off.
export function passesLeft(cap: PassCap, used: number): number | null {
  return cap.on ? Math.max(0, cap.count - used) : null;
}
