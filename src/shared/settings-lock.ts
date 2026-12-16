// Locked settings: the options page sits behind a lock while a visit's timer is
// running ('blocking', no way to unlock) or always ('forever', unlocked after a
// wait of `waitMinutes`). Set on the options page.
export const SETTINGS_LOCK_KEY = 'settingsLock';

export const MIN_UNLOCK_WAIT = 1;
export const MAX_UNLOCK_WAIT = 30;
export type LockWhen = 'blocking' | 'forever';
export interface SettingsLock {
  on: boolean;
  when: LockWhen;
  waitMinutes: number;
}
export const DEFAULT_SETTINGS_LOCK: SettingsLock = {
  on: false,
  when: 'blocking',
  waitMinutes: 1,
};

export function readSettingsLock(value: unknown): SettingsLock {
  const v = (value ?? {}) as Partial<SettingsLock>;
  return {
    on: v.on === true,
    when: v.when === 'forever' ? 'forever' : 'blocking',
    waitMinutes:
      Number.isInteger(v.waitMinutes) &&
      v.waitMinutes! >= MIN_UNLOCK_WAIT &&
      v.waitMinutes! <= MAX_UNLOCK_WAIT
        ? v.waitMinutes!
        : DEFAULT_SETTINGS_LOCK.waitMinutes,
  };
}

// visitRunning: time is left on a Continue visit.
export function isLocked(lock: SettingsLock, visitRunning: boolean): boolean {
  return lock.on && (lock.when === 'forever' || visitRunning);
}
