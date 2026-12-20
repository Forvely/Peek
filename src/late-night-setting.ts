import { LATE_NIGHT_KEY, readLateNight } from './shared/late-night';
import type { LateNight } from './shared/late-night';

// The late-night reminder in the timer card's Advanced settings: a switch and
// the hours it covers.
export async function mountLateNight(): Promise<void> {
  const switchEl = document.querySelector<HTMLButtonElement>('#late-night');
  const start = document.querySelector<HTMLInputElement>('#late-night-start');
  const end = document.querySelector<HTMLInputElement>('#late-night-end');
  const message = document.querySelector<HTMLElement>('.late-night-message');
  if (!switchEl || !start || !end || !message)
    throw new Error('Late-night controls are missing.');

  let settings: LateNight = readLateNight(undefined);
  const render = () => {
    switchEl.setAttribute('aria-checked', String(settings.on));
    start.value = settings.start;
    end.value = settings.end;
  };
  const save = (next: LateNight, done: string) => {
    const before = settings;
    settings = next;
    render();
    chrome.storage.local
      .set({ [LATE_NIGHT_KEY]: settings })
      .then(() => {
        message.textContent = done;
      })
      .catch((error) => {
        settings = before;
        render();
        message.textContent =
          'Could not save the reminder. Please reopen this page.';
        console.error(error);
      });
  };

  switchEl.addEventListener('click', () =>
    save(
      { ...settings, on: !settings.on },
      settings.on
        ? 'Saved. The block page no longer reminds you about bedtime.'
        : `Saved. From ${settings.start} to ${settings.end} the block page reminds you to go to bed.`,
    ),
  );
  // Saves only a complete pair of different times; otherwise says why.
  const changeHours = () => {
    if (!start.value || !end.value) {
      message.textContent = 'Pick a time for both the start and the end.';
      return;
    }
    if (start.value === end.value) {
      message.textContent = 'Start and end need to be different times.';
      return;
    }
    save(
      { ...settings, start: start.value, end: end.value },
      `Saved. Late night runs from ${start.value} to ${end.value}.`,
    );
  };
  start.addEventListener('change', changeHours);
  end.addEventListener('change', changeHours);

  try {
    settings = readLateNight(
      (await chrome.storage.local.get(LATE_NIGHT_KEY))[LATE_NIGHT_KEY],
    );
  } catch (error) {
    console.error(error);
  }
  render();
  switchEl.disabled = start.disabled = end.disabled = false;
}
