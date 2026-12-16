import { today } from './forced-wait';

// Daily pass cap: each blacklisted site allows `count` uses of Continue a day.
// Set on the options page.
export const PASS_CAP_KEY = 'passCap';
// Uses of Continue so far today, per blacklist entry: { day, sites: { site: n } }.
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

// Today's uses per site; yesterday's counts don't carry over.
export function readPassUses(
  value: unknown,
  day = today(),
): Record<string, number> {
  const v = value as { day?: unknown; sites?: unknown } | undefined;
  return v?.day === day && v.sites && typeof v.sites === 'object'
    ? (v.sites as Record<string, number>)
    : {};
}

// Passes left today for a site, or null when the cap is off.
export function passesLeft(
  cap: PassCap,
  uses: Record<string, number>,
  site: string,
): number | null {
  if (!cap.on) return null;
  const used = uses[site];
  return Math.max(0, cap.count - (typeof used === 'number' ? used : 0));
}
