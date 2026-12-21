import {
  MAX_TIMER_MINUTES,
  MIN_TIMER_MINUTES,
  TIMER_MINUTES_KEY,
  clampTimerMinutes,
  readTimerMinutes,
} from './shared/timer-length';

// The "Time per visit" control: a minutes field with − and + buttons and a few
// common lengths. Every change saves straight to storage.
export async function mountTimerLength(): Promise<void> {
  const input = document.querySelector<HTMLInputElement>('#timer-minutes');
  const steps = document.querySelectorAll<HTMLButtonElement>(
    '.timer-length .minutes-dial [data-step]',
  );
  const presets = document.querySelectorAll<HTMLButtonElement>(
    '.timer-length .minute-presets [data-minutes]',
  );
  const message = document.querySelector<HTMLElement>('.timer-message');
  if (!input || !message) throw new Error('Timer length controls are missing.');

  input.min = String(MIN_TIMER_MINUTES);
  input.max = String(MAX_TIMER_MINUTES);
  let minutes = readTimerMinutes(undefined);

  const render = () => {
    input.value = String(minutes);
    input.style.setProperty('--digits', String(String(minutes).length));
    // Lets the lock-in lengths re-cap: setting value fires no event of its own.
    input.dispatchEvent(new Event('input'));
    for (const step of steps) {
      const delta = Number(step.dataset.step);
      step.disabled =
        delta < 0 ? minutes <= MIN_TIMER_MINUTES : minutes >= MAX_TIMER_MINUTES;
    }
    for (const preset of presets)
      preset.setAttribute(
        'aria-pressed',
        String(Number(preset.dataset.minutes) === minutes),
      );
  };

  const set = (next: number) => {
    const clamped = clampTimerMinutes(next);
    const changed = clamped !== minutes;
    minutes = clamped;
    render();
    if (!changed) return;
    chrome.storage.local
      .set({ [TIMER_MINUTES_KEY]: minutes })
      .then(() => {
        message.textContent = '';
      })
      .catch((error) => {
        message.textContent =
          'Could not save the time. Please reopen this page.';
        console.error(error);
      });
  };

  for (const step of steps)
    step.addEventListener('click', () =>
      set(minutes + Number(step.dataset.step)),
    );
  for (const preset of presets)
    preset.addEventListener('click', () => set(Number(preset.dataset.minutes)));

  // Typing saves once the number is complete: on Enter or when the field loses focus.
  const commit = () => {
    const typed = Number(input.value);
    if (input.value.trim() === '' || !Number.isFinite(typed)) {
      message.textContent = `Type a number of minutes from ${MIN_TIMER_MINUTES} to ${MAX_TIMER_MINUTES}.`;
      render();
      return;
    }
    if (typed < MIN_TIMER_MINUTES || typed > MAX_TIMER_MINUTES)
      message.textContent = `Pick from ${MIN_TIMER_MINUTES} to ${MAX_TIMER_MINUTES} minutes.`;
    set(typed);
  };
  input.addEventListener('change', commit);
  input.addEventListener('input', () =>
    input.style.setProperty('--digits', String(input.value.length || 1)),
  );
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') input.blur();
  });

  try {
    minutes = readTimerMinutes(
      (await chrome.storage.local.get(TIMER_MINUTES_KEY))[TIMER_MINUTES_KEY],
    );
  } catch (error) {
    console.error(error);
  }
  render();
  input.disabled = false;
}
