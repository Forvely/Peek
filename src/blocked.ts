import './styles.css';
import {
  TIMER_MINUTES_KEY,
  minutesLabel,
  readTimerMinutes,
} from './shared/timer-length';

const params = new URLSearchParams(window.location.search);
const destination = params.get('destination');
const title = document.querySelector('#blocked-title');
try {
  if (destination && title)
    title.textContent = `No time left for ${new URL(destination).hostname.replace(/^www\./, '')}`;
} catch {
  /* Keep the generic title for an unreadable destination. */
}
const continueButton =
  document.querySelector<HTMLButtonElement>('#continue-site');
const blockedStatus = document.createElement('p');
blockedStatus.setAttribute('role', 'status');
continueButton?.after(blockedStatus);

let timerMinutes = readTimerMinutes(undefined);
const timerNote = document.querySelector('#timer-note');
const showTimerMinutes = () => {
  if (timerNote)
    timerNote.textContent = `Continue gives you ${minutesLabel(timerMinutes)}. They only count down while a blocked site is the tab in front of you.`;
};
chrome.storage.local
  .get(TIMER_MINUTES_KEY)
  .then((stored) => {
    timerMinutes = readTimerMinutes(stored[TIMER_MINUTES_KEY]);
    showTimerMinutes();
  })
  .catch(console.error);

continueButton?.addEventListener('click', async () => {
  if (!destination || continueButton.disabled) return;
  continueButton.disabled = true;
  try {
    const durationMs = timerMinutes * 60 * 1000;
    const response = await chrome.runtime.sendMessage({
      type: 'start-site-timer',
      durationMs,
      destination,
    });
    if (!response?.ok)
      throw new Error('Could not start the timer. Please try again.');
    window.location.href = destination;
  } catch (error) {
    blockedStatus.textContent =
      error instanceof Error ? error.message : 'Could not start the timer.';
    continueButton.disabled = false;
  }
});
