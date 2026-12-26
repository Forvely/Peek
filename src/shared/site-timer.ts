export interface SiteTimer {
  remainingMs: number;
  activeTabId: number | null;
  activeSince: number | null;
  // A lock-in session: no other visit can replace it while time is left.
  locked?: true;
  // When the time was last granted or counting down (ms).
  usedAt?: number;
}

export function settleTimer(timer: SiteTimer, now: number): SiteTimer {
  return {
    ...timer,
    remainingMs: Math.max(
      0,
      timer.remainingMs -
        (timer.activeSince === null ? 0 : Math.max(0, now - timer.activeSince)),
    ),
    activeSince: timer.activeSince === null ? null : now,
  };
}

export function readTimer(value: unknown): SiteTimer | null {
  if (!value || typeof value !== 'object') return null;
  const timer = value as Partial<SiteTimer>;
  if (
    typeof timer.remainingMs !== 'number' ||
    !Number.isFinite(timer.remainingMs) ||
    timer.remainingMs < 0
  )
    return null;
  return {
    remainingMs: timer.remainingMs,
    activeTabId:
      typeof timer.activeTabId === 'number' ? timer.activeTabId : null,
    activeSince:
      typeof timer.activeSince === 'number' &&
      Number.isFinite(timer.activeSince)
        ? timer.activeSince
        : null,
    ...(timer.locked === true && { locked: true }),
    ...(Number.isFinite(timer.usedAt) && { usedAt: timer.usedAt }),
  };
}
