// Leftover time is cleared once no blocked site has used it for this many
// hours. Off (0) by default: the time waits until you come back.
export const TIMER_RESET_KEY = 'timerResetHours';
export const TIMER_RESET_HOURS = [0, 1, 3, 6, 12, 24];

export function readTimerResetHours(value: unknown): number {
  return TIMER_RESET_HOURS.includes(value as number) ? (value as number) : 0;
}
