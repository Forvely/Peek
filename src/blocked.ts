import './styles.css';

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

continueButton?.addEventListener('click', async () => {
  if (!destination || continueButton.disabled) return;
  continueButton.disabled = true;
  try {
    const durationMs = 5 * 60 * 1000;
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
