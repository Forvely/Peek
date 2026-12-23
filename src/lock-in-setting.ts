import { LOCK_IN_KEY, readLockIn } from './shared/lock-in';

// Saves the Lock-in session controls. blocking-methods.ts already makes the
// switch react and caps the lengths; this loads and stores them.
export async function mountLockIn(): Promise<void> {
  const sw = document.querySelector<HTMLButtonElement>(
    '[aria-controls="m-lock-config"]',
  );
  const config = document.querySelector<HTMLElement>('#m-lock-config');
  const lengths = document.querySelector<HTMLElement>('[data-lock-lengths]');
  if (!sw || !config || !lengths)
    throw new Error('Lock-in session controls are missing.');
  const boxes = [...lengths.querySelectorAll('input')];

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
  for (const box of boxes)
    box.checked = settings.lengths.includes(Number(box.value));
  lengths.dispatchEvent(new Event('change'));

  const save = () => {
    settings = readLockIn({
      on: sw.getAttribute('aria-checked') === 'true',
      lengths: boxes
        .filter((box) => box.checked)
        .map((box) => Number(box.value)),
    });
    chrome.storage.local.set({ [LOCK_IN_KEY]: settings }).catch(console.error);
  };
  sw.addEventListener('click', save);
  lengths.addEventListener('change', save);
}
