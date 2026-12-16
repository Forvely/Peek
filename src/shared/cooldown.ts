// Cooldown: once a visit's time runs out, no blocked site can get another pass
// for a while. Set on the options page.
export const COOLDOWN_KEY = 'cooldown';
// Whether a visit from Continue is running, and when the last one ended (ms).
// Kept even while Cooldown is off, so turning it on applies straight away.
export const COOLDOWN_VISITS_KEY = 'cooldownVisits';

export const MIN_COOLDOWN = 5;
export const MAX_COOLDOWN = 480;
export interface Cooldown {
  on: boolean;
  minutes: number;
}
// Off by default, so updating doesn't lock anyone out who didn't ask for it.
export const DEFAULT_COOLDOWN: Cooldown = { on: false, minutes: 30 };

export function readCooldown(value: unknown): Cooldown {
  const v = (value ?? {}) as Partial<Cooldown>;
  return {
    on: v.on === true,
    minutes:
      Number.isInteger(v.minutes) &&
      v.minutes! >= MIN_COOLDOWN &&
      v.minutes! <= MAX_COOLDOWN
        ? v.minutes!
        : DEFAULT_COOLDOWN.minutes,
  };
}

export interface CooldownVisits {
  running: boolean;
  ended: number | null;
}

export function readCooldownVisits(value: unknown): CooldownVisits {
  const v = (value ?? {}) as Partial<CooldownVisits>;
  return {
    running: v.running === true,
    ended:
      typeof v.ended === 'number' && Number.isFinite(v.ended) ? v.ended : null,
  };
}

// When blocked sites can get a pass again, or null if they already can.
export function cooldownEndsAt(
  settings: Cooldown,
  visits: CooldownVisits,
  now = Date.now(),
): number | null {
  if (!settings.on || visits.ended === null) return null;
  const ends = visits.ended + settings.minutes * 60000;
  return ends > now ? ends : null;
}
