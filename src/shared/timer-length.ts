// How many minutes Continue on the block page gives you. Set on the options page.
export const TIMER_MINUTES_KEY = 'timerMinutes';
export const DEFAULT_TIMER_MINUTES = 5;
export const MIN_TIMER_MINUTES = 1;
export const MAX_TIMER_MINUTES = 120;

export function clampTimerMinutes(value: number): number {
  return Math.min(
    MAX_TIMER_MINUTES,
    Math.max(MIN_TIMER_MINUTES, Math.round(value)),
  );
}

export function readTimerMinutes(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? clampTimerMinutes(value)
    : DEFAULT_TIMER_MINUTES;
}

export function minutesLabel(minutes: number): string {
  return minutes === 1 ? '1 minute' : `${minutes} minutes`;
}
