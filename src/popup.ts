import './styles.css';
import { mountSettings } from './shared/settings-view';

void mountSettings();

document.querySelector('#open-options')?.addEventListener('click', () => {
  void chrome.runtime.openOptionsPage().catch((error: unknown) => {
    const status = document.querySelector('#status');
    if (status) status.textContent = 'Could not open settings. Try again.';
    console.error(error);
  });
});

document.querySelector('#clear-timer')?.addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'reset-site-timer' });
});
