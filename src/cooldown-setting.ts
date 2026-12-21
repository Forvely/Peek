import {
  COOLDOWN_KEY,
  MAX_COOLDOWN,
  MIN_COOLDOWN,
  readCooldown,
} from './shared/cooldown';

// Saves the Cooldown controls. blocking-methods.ts already makes the switch and
// minutes dial react; this loads their saved state and stores changes.
export async function mountCooldown(): Promise<void> {
  const sw = document.querySelector<HTMLButtonElement>(
    '[aria-controls="m-cool-config"]',
  );
  const config = document.querySelector<HTMLElement>('#m-cool-config');
  const input = document.querySelector<HTMLInputElement>('#m-cool-minutes');
  if (!sw || !config || !input)
    throw new Error('Cooldown controls are missing.');

  let settings = readCooldown(undefined);
  try {
    settings = readCooldown(
      (await chrome.storage.local.get(COOLDOWN_KEY))[COOLDOWN_KEY],
    );
  } catch (error) {
    console.error(error);
  }
  sw.setAttribute('aria-checked', String(settings.on));
  // Off until the saved state is in, so a click can't land on the default.
  sw.disabled = false;
  config.hidden = !settings.on;
  input.min = String(MIN_COOLDOWN);
  input.max = String(MAX_COOLDOWN);
  input.value = String(settings.minutes);
  // The dial's own change handler redraws its buttons and presets.
  input.dispatchEvent(new Event('change'));

  const save = () =>
    chrome.storage.local
      .set({
        [COOLDOWN_KEY]: readCooldown({
          on: sw.getAttribute('aria-checked') === 'true',
          minutes: Number(input.value), // Already rounded and clamped by the dial.
        }),
      })
      .catch(console.error);
  // Registered after the dial's own handlers, so they see its new value.
  sw.addEventListener('click', save);
  config.addEventListener('click', save);
  input.addEventListener('change', save);
}
