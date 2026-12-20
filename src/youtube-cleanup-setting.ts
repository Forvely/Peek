import { YOUTUBE_CLEANUP_KEYS } from './shared/youtube-cleanup';

// The three YouTube cleanup switches in the YouTube advanced settings. Each
// switch names its storage key in data-key and saves on click.
export async function mountYoutubeCleanup(): Promise<void> {
  const switches = [
    ...document.querySelectorAll<HTMLButtonElement>('.yt-cleanup .switch'),
  ];
  if (switches.length !== YOUTUBE_CLEANUP_KEYS.length)
    throw new Error('YouTube cleanup switches are missing.');

  for (const switchEl of switches)
    switchEl.addEventListener('click', async () => {
      const key = switchEl.dataset.key!;
      const on = switchEl.getAttribute('aria-checked') !== 'true';
      switchEl.setAttribute('aria-checked', String(on));
      try {
        await chrome.storage.local.set({ [key]: on });
      } catch (error) {
        switchEl.setAttribute('aria-checked', String(!on));
        console.error(error);
      }
    });

  const render = (values: Record<string, unknown>) => {
    for (const switchEl of switches) {
      const key = switchEl.dataset.key!;
      if (key in values)
        switchEl.setAttribute('aria-checked', String(values[key] === true));
    }
  };

  // Follow storage so the switches stay right if changed in another tab.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const key of YOUTUBE_CLEANUP_KEYS)
      if (changes[key]) render({ [key]: changes[key].newValue });
  });
  try {
    const values = await chrome.storage.local.get([...YOUTUBE_CLEANUP_KEYS]);
    render(
      Object.fromEntries(
        YOUTUBE_CLEANUP_KEYS.map((key) => [key, values[key] ?? false]),
      ),
    );
  } catch (error) {
    console.error(error);
  }
  for (const switchEl of switches) switchEl.disabled = false;
}
