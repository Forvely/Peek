import { PAGE_PASS_ON_KEYS, readPagePassOn } from './shared/page-pass';

// The one-page pass switches: videos in the YouTube settings, posts in Reddit's.
export async function mountPagePass(
  noun: keyof typeof PAGE_PASS_ON_KEYS,
): Promise<void> {
  const key = PAGE_PASS_ON_KEYS[noun];
  const switchEl = document.querySelector<HTMLButtonElement>(`#${noun}-pass`);
  if (!switchEl) throw new Error(`The ${noun} pass switch is missing.`);

  const render = (value: unknown) =>
    switchEl.setAttribute('aria-checked', String(readPagePassOn(value)));
  switchEl.addEventListener('click', async () => {
    const on = switchEl.getAttribute('aria-checked') !== 'true';
    render(on);
    try {
      await chrome.storage.local.set({ [key]: on });
    } catch (error) {
      render(!on);
      console.error(error);
    }
  });
  // Follow storage so the switch stays right if changed in another tab.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[key]) render(changes[key].newValue);
  });
  try {
    render((await chrome.storage.local.get(key))[key]);
  } catch (error) {
    console.error(error);
  }
  switchEl.disabled = false;
}
