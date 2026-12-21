import {
  MAX_PASSES,
  MIN_PASSES,
  PASS_CAP_KEY,
  readPassCap,
} from './shared/pass-cap';

// Saves the Daily pass cap controls. blocking-methods.ts already makes the
// switch and stepper react; this loads their saved state and stores changes.
export async function mountPassCap(): Promise<void> {
  const sw = document.querySelector<HTMLButtonElement>(
    '[aria-controls="m-cap-config"]',
  );
  const config = document.querySelector<HTMLElement>('#m-cap-config');
  const stepper = config?.querySelector<HTMLElement>('.stepper');
  const output = stepper?.querySelector('output');
  const dots = stepper?.querySelector<HTMLElement>('.pass-dots');
  if (!sw || !config || !stepper || !output || !dots)
    throw new Error('Daily pass cap controls are missing.');

  let settings = readPassCap(undefined);
  try {
    settings = readPassCap(
      (await chrome.storage.local.get(PASS_CAP_KEY))[PASS_CAP_KEY],
    );
  } catch (error) {
    console.error(error);
  }

  sw.setAttribute('aria-checked', String(settings.on));
  // Off until the saved state is in, so a click can't land on the default.
  sw.disabled = false;
  config.hidden = !settings.on;
  output.value = String(settings.count);
  for (const button of stepper.querySelectorAll<HTMLButtonElement>(
    '[data-dir]',
  ))
    button.disabled =
      button.dataset.dir === '1'
        ? settings.count >= MAX_PASSES
        : settings.count <= MIN_PASSES;
  dots.replaceChildren(
    ...Array.from({ length: settings.count }, () =>
      document.createElement('i'),
    ),
  );

  const save = () =>
    chrome.storage.local
      .set({
        [PASS_CAP_KEY]: readPassCap({
          on: sw.getAttribute('aria-checked') === 'true',
          count: Number(output.value),
        }),
      })
      .catch(console.error);
  sw.addEventListener('click', save);
  stepper.addEventListener('click', save);
}
