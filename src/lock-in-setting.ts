import { LOCK_IN_KEY, readLockIn } from './shared/lock-in';

// Saves the Lock-in session controls. blocking-methods.ts already makes the
// switch and pills react and caps the lengths; this loads and stores them.
export async function mountLockIn(): Promise<void> {
  const sw = document.querySelector<HTMLButtonElement>(
    '[aria-controls="m-lock-config"]',
  );
  const config = document.querySelector<HTMLElement>('#m-lock-config');
  const lengths = document.querySelector<HTMLElement>('[data-lock-lengths]');
  if (!sw || !config || !lengths)
    throw new Error('Lock-in session controls are missing.');
  const pills = lengths.querySelectorAll<HTMLButtonElement>('[data-minutes]');

  let settings = readLockIn(undefined);
  try {
    settings = readLockIn(
      (await chrome.storage.local.get(LOCK_IN_KEY))[LOCK_IN_KEY],
    );
  } catch (error) {
    console.error(error);
  }

  sw.setAttribute('aria-checked', String(settings.on));
  // Off until the saved state is in, so a click can't land on the default.
  sw.disabled = false;
  config.hidden = !settings.on;
  for (const pill of pills)
    pill.setAttribute(
      'aria-pressed',
      String(
        !pill.disabled &&
          settings.lengths.includes(Number(pill.dataset.minutes)),
      ),
    );

  const save = () => {
    settings = readLockIn({
      on: sw.getAttribute('aria-checked') === 'true',
      lengths: [...pills]
        .filter((pill) => pill.getAttribute('aria-pressed') === 'true')
        .map((pill) => Number(pill.dataset.minutes)),
    });
    chrome.storage.local.set({ [LOCK_IN_KEY]: settings }).catch(console.error);
  };
  sw.addEventListener('click', save);
  lengths.addEventListener('change', save);
}
