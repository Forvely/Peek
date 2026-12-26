// Lock-in session: on the block page you pick how long the visit lasts, and
// once it starts it can't be swapped for another visit. Clear timer still ends
// it. Set on the options page.
export const LOCK_IN_KEY = 'lockIn';

export interface LockIn {
  on: boolean;
  lengths: number[]; // minutes offered on the block page
}

export const LOCK_LENGTHS = [1, 2, 5, 10, 15, 30];
// Off by default, so updating doesn't add a hurdle nobody asked for.
export const DEFAULT_LOCK_IN: LockIn = { on: false, lengths: [1, 2, 5] };

export function readLockIn(value: unknown): LockIn {
  const v = (value ?? {}) as Partial<LockIn>;
  return {
    on: v.on === true,
    lengths: Array.isArray(v.lengths)
      ? LOCK_LENGTHS.filter((m) => v.lengths!.includes(m))
      : DEFAULT_LOCK_IN.lengths,
  };
}

// Lengths the block page offers: the ones shorter than the time per visit,
// then the time per visit itself.
export function lockInChoices(
  settings: LockIn,
  timerMinutes: number,
): number[] {
  return [...settings.lengths.filter((m) => m < timerMinutes), timerMinutes];
}
