import {
  MAX_REASON,
  MIN_REASON,
  TYPED_COMMITMENT_KEY,
  readTypedCommitment,
} from './shared/typed-commitment';

// Saves the Typed commitment controls. blocking-methods.ts already makes the
// switch, pills and stepper react; this loads their saved state and stores changes.
export async function mountTypedCommitment(): Promise<void> {
  const sw = document.querySelector<HTMLButtonElement>(
    '[aria-controls="m-type-config"]',
  );
  const config = document.querySelector<HTMLElement>('#m-type-config');
  const modes = document.querySelector<HTMLElement>('[data-type-mode]');
  const sentence =
    document.querySelector<HTMLTextAreaElement>('#m-type-sentence');
  const stepper = document.querySelector<HTMLElement>(
    '[data-type-panel="reason"] .stepper',
  );
  const output = stepper?.querySelector('output');
  if (!sw || !config || !modes || !sentence || !stepper || !output)
    throw new Error('Typed commitment controls are missing.');

  let settings = readTypedCommitment(undefined);
  try {
    settings = readTypedCommitment(
      (await chrome.storage.local.get(TYPED_COMMITMENT_KEY))[
        TYPED_COMMITMENT_KEY
      ],
    );
  } catch (error) {
    console.error(error);
  }

  sw.setAttribute('aria-checked', String(settings.on));
  // Off until the saved state is in, so a click can't land on the default.
  sw.disabled = false;
  config.hidden = !settings.on;
  for (const pill of modes.querySelectorAll('button'))
    pill.setAttribute(
      'aria-pressed',
      String(pill.dataset.value === settings.mode),
    );
  modes.dispatchEvent(new Event('change', { bubbles: true }));
  sentence.value = settings.sentence;
  output.value = String(settings.minLength);
  for (const button of stepper.querySelectorAll<HTMLButtonElement>(
    '[data-dir]',
  ))
    button.disabled =
      button.dataset.dir === '1'
        ? settings.minLength >= MAX_REASON
        : settings.minLength <= MIN_REASON;

  const save = () => {
    settings = readTypedCommitment({
      on: sw.getAttribute('aria-checked') === 'true',
      mode: modes.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
        ?.dataset.value,
      sentence: sentence.value,
      minLength: Number(output.value),
    });
    chrome.storage.local
      .set({ [TYPED_COMMITMENT_KEY]: settings })
      .catch(console.error);
  };
  sw.addEventListener('click', save);
  modes.addEventListener('change', save);
  sentence.addEventListener('input', save);
  stepper.addEventListener('click', save);
  // A blank sentence is saved as the default one; show that once editing ends.
  sentence.addEventListener('change', () => {
    sentence.value = settings.sentence;
  });
}
