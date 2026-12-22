import { TIMER_RESET_KEY, readTimerResetHours } from './shared/timer-reset';

// The "Clear unused time" choice in the timer card's Advanced settings.
export async function mountTimerReset(): Promise<void> {
  const pills = document.querySelectorAll<HTMLButtonElement>(
    '.timer-reset [data-hours]',
  );
  const message = document.querySelector<HTMLElement>('.timer-reset-message');
  if (!pills.length || !message)
    throw new Error('Timer reset controls are missing.');

  let hours = readTimerResetHours(undefined);
  const render = () => {
    for (const pill of pills)
      pill.setAttribute(
        'aria-pressed',
        String(Number(pill.dataset.hours) === hours),
      );
  };
  for (const pill of pills)
    pill.addEventListener('click', async () => {
      const before = hours;
      hours = Number(pill.dataset.hours);
      render();
      try {
        await chrome.storage.local.set({ [TIMER_RESET_KEY]: hours });
        message.textContent = '';
      } catch (error) {
        hours = before;
        render();
        message.textContent =
          'Could not save the choice. Please reopen this page.';
        console.error(error);
      }
    });

  try {
    hours = readTimerResetHours(
      (await chrome.storage.local.get(TIMER_RESET_KEY))[TIMER_RESET_KEY],
    );
  } catch (error) {
    console.error(error);
  }
  render();
  for (const pill of pills) pill.disabled = false;
}
