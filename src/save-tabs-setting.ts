import {
  SAVE_HOMEPAGES_KEY,
  SAVE_TABS_KEY,
  readSaveTabSettings,
} from './shared/saved-tabs';

// The two saved-tabs switches in the Domains advanced settings. Each click saves
// straight to storage. "Save homepages too" only matters while saving is on.
export async function mountSaveTabSettings(): Promise<void> {
  const saveTabs = document.querySelector<HTMLButtonElement>('#save-tabs');
  const saveHomepages =
    document.querySelector<HTMLButtonElement>('#save-homepages');
  if (!saveTabs || !saveHomepages)
    throw new Error('Saved tabs switches are missing.');

  let settings = readSaveTabSettings({});
  const render = () => {
    saveTabs.setAttribute('aria-checked', String(settings.saveTabs));
    saveHomepages.setAttribute('aria-checked', String(settings.saveHomepages));
    saveTabs.disabled = false;
    saveHomepages.disabled = !settings.saveTabs;
  };

  const flip = (switchEl: HTMLButtonElement, key: string) => {
    switchEl.addEventListener('click', async () => {
      const on = switchEl.getAttribute('aria-checked') !== 'true';
      switchEl.setAttribute('aria-checked', String(on));
      try {
        await chrome.storage.local.set({ [key]: on });
      } catch (error) {
        switchEl.setAttribute('aria-checked', String(!on));
        console.error(error);
      }
    });
  };
  flip(saveTabs, SAVE_TABS_KEY);
  flip(saveHomepages, SAVE_HOMEPAGES_KEY);

  // Follow storage so the switches stay right if changed in another tab.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (
      area !== 'local' ||
      (!changes[SAVE_TABS_KEY] && !changes[SAVE_HOMEPAGES_KEY])
    )
      return;
    void load();
  });
  const load = async () => {
    try {
      settings = readSaveTabSettings(
        await chrome.storage.local.get([SAVE_TABS_KEY, SAVE_HOMEPAGES_KEY]),
      );
    } catch (error) {
      console.error(error);
    }
    render();
  };
  await load();
}
