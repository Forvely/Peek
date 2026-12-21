import { readTimer } from './shared/site-timer';
import {
  MAX_UNLOCK_WAIT,
  MIN_UNLOCK_WAIT,
  SETTINGS_LOCK_KEY,
  isLocked,
  readSettingsLock,
} from './shared/settings-lock';
import type { SettingsLock } from './shared/settings-lock';

// The worker mirrors the visit timer here on every change, expiry included.
const SITE_TIMER_KEY = 'siteTimer';
const visitRunning = (value: unknown) =>
  (readTimer(value)?.remainingMs ?? 0) > 0;

// Saves the Locked settings controls (blocking-methods.ts makes them react) and
// covers the page while a lock applies. The lock settings in force are the ones
// saved when the page opened, so turning the lock on doesn't trap you mid-setup.
export async function mountSettingsLock(): Promise<void> {
  const sw = document.querySelector<HTMLButtonElement>(
    '[aria-controls="m-settings-config"]',
  );
  const config = document.querySelector<HTMLElement>('#m-settings-config');
  const when = config?.querySelector<HTMLElement>('[data-lock-when]');
  const warning = config?.querySelector<HTMLElement>('[data-lock-forever]');
  const blockingNote = config?.querySelector<HTMLElement>(
    '[data-lock-blocking]',
  );
  const stepper = config?.querySelector<HTMLElement>('.stepper');
  const waitField = stepper?.closest<HTMLElement>('.config-field');
  const output = stepper?.querySelector('output');
  if (
    !sw ||
    !config ||
    !when ||
    !warning ||
    !blockingNote ||
    !stepper ||
    !waitField ||
    !output
  )
    throw new Error('Locked settings controls are missing.');

  let lock = readSettingsLock(undefined);
  let running = false;
  try {
    const stored = await chrome.storage.local.get([
      SETTINGS_LOCK_KEY,
      SITE_TIMER_KEY,
    ]);
    lock = readSettingsLock(stored[SETTINGS_LOCK_KEY]);
    running = visitRunning(stored[SITE_TIMER_KEY]);
  } catch (error) {
    console.error(error);
  }

  const inForce = lock;
  let hide: (() => void) | null = null;
  const sync = () => {
    const locked = isLocked(inForce, running);
    if (locked && !hide) hide = showLock(inForce);
    // A forever lock goes only through its own unlock wait.
    if (!locked && hide && inForce.when === 'blocking') {
      hide();
      hide = null;
    }
  };
  sync();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !(SITE_TIMER_KEY in changes)) return;
    running = visitRunning(changes[SITE_TIMER_KEY]!.newValue);
    sync();
  });

  const renderMode = () => {
    warning.hidden = lock.when !== 'forever';
    blockingNote.hidden = lock.when !== 'blocking';
    // Only a forever lock can be unlocked, so only it has a wait.
    waitField.hidden = lock.when !== 'forever';
  };
  sw.setAttribute('aria-checked', String(lock.on));
  // Off until the saved state is in, so a click can't land on the default.
  sw.disabled = false;
  config.hidden = !lock.on;
  for (const pill of when.querySelectorAll('button'))
    pill.setAttribute('aria-pressed', String(pill.dataset.value === lock.when));
  renderMode();
  output.value = String(lock.waitMinutes);
  for (const button of stepper.querySelectorAll<HTMLButtonElement>(
    '[data-dir]',
  ))
    button.disabled =
      button.dataset.dir === '1'
        ? lock.waitMinutes >= MAX_UNLOCK_WAIT
        : lock.waitMinutes <= MIN_UNLOCK_WAIT;

  const save = () => {
    lock = readSettingsLock({
      on: sw.getAttribute('aria-checked') === 'true',
      when: when.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
        ?.dataset.value,
      waitMinutes: Number(output.value),
    });
    renderMode();
    chrome.storage.local
      .set({ [SETTINGS_LOCK_KEY]: lock })
      .catch(console.error);
  };
  sw.addEventListener('click', save);
  when.addEventListener('change', save);
  stepper.addEventListener('click', save);
}

// Covers the page with the lock; returns a function that takes it away.
function showLock(lock: SettingsLock): () => void {
  const page = document.querySelector<HTMLElement>('main.options')!;
  page.inert = true;
  page.classList.add('locked');

  const overlay = document.createElement('div');
  overlay.className = 'settings-lock';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'settings-lock-title');
  overlay.setAttribute('aria-describedby', 'settings-lock-why');
  const minutes =
    lock.waitMinutes === 1 ? '1 minute' : `${lock.waitMinutes} minutes`;
  const forever = lock.when === 'forever';
  overlay.innerHTML = `
    <svg class="lock-icon" viewBox="0 0 200 240" aria-hidden="true">
      <path d="M50 110V70a50 50 0 0 1 100 0v40" fill="none" stroke="currentColor" stroke-width="22" stroke-linecap="round" />
      <rect x="14" y="100" width="172" height="134" rx="30" fill="currentColor" />
    </svg>
    <div class="lock-text" tabindex="-1">
      <h2 id="settings-lock-title">Settings are locked</h2>
      <p id="settings-lock-why">${
        forever
          ? `You locked these settings for good. Unlocking takes ${minutes} of waiting.`
          : "Your Continue timer is running. Settings open again once it's used up or cleared."
      }</p>
      ${forever ? '<button type="button">Unlock</button><p class="lock-status" role="status"></p>' : ''}
    </div>`;
  document.body.append(overlay);
  const hide = () => {
    overlay.remove();
    page.inert = false;
    page.classList.remove('locked');
  };

  const button = overlay.querySelector('button');
  // Focus moves into the dialog so the faded page behind isn't left focused.
  (button ?? overlay.querySelector<HTMLElement>('.lock-text')!).focus();
  const status = overlay.querySelector<HTMLElement>('.lock-status');
  button?.addEventListener('click', () => {
    button.disabled = true;
    status!.textContent = `Unlocking in ${minutes}. Keep this page open.`;
    const end = Date.now() + lock.waitMinutes * 60_000;
    const tick = () => {
      const left = Math.ceil((end - Date.now()) / 1000);
      if (left > 0) {
        button.textContent = `Unlock in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
        return;
      }
      clearInterval(timer);
      hide();
    };
    const timer = setInterval(tick, 250);
    tick();
  });
  return hide;
}
