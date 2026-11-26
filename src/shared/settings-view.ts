import { readSettings, saveSettings } from './settings';

export async function mountSettings(): Promise<void> {
  const toggle = document.querySelector<HTMLInputElement>('#enabled');
  const status = document.querySelector<HTMLElement>('#status');
  if (!toggle || !status) throw new Error('Settings controls are missing.');

  const showError = (error: unknown) => {
    status.textContent = 'Could not access settings. Please reopen this page.';
    console.error(error);
  };

  // Register before reading so changes in another extension view are observed.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.enabled) {
      const value: unknown = changes.enabled.newValue;
      toggle.checked = typeof value === 'boolean' ? value : true;
      status.textContent = 'Settings updated.';
    }
  });

  try {
    toggle.checked = (await readSettings()).enabled;
    toggle.disabled = false;
    status.textContent = 'Settings are saved on this device.';
  } catch (error) {
    showError(error);
    return;
  }

  toggle.addEventListener('change', async () => {
    toggle.disabled = true;
    try {
      await saveSettings({ enabled: toggle.checked });
      status.textContent = 'Settings saved.';
    } catch (error) {
      toggle.checked = !toggle.checked;
      showError(error);
    } finally {
      toggle.disabled = false;
    }
  });
}
