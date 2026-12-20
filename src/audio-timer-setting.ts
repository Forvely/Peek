import { KEEP_TIMER_FOR_AUDIO_KEY } from './shared/audio-timer';

// The "keep the timer going for audio" switch in the Domains advanced settings.
export async function mountAudioTimer(): Promise<void> {
  const switchEl = document.querySelector<HTMLButtonElement>('#audio-timer');
  if (!switchEl) throw new Error('Audio timer switch is missing.');

  switchEl.addEventListener('click', async () => {
    const on = switchEl.getAttribute('aria-checked') !== 'true';
    switchEl.setAttribute('aria-checked', String(on));
    try {
      await chrome.storage.local.set({ [KEEP_TIMER_FOR_AUDIO_KEY]: on });
    } catch (error) {
      switchEl.setAttribute('aria-checked', String(!on));
      console.error(error);
    }
  });
  // Follow storage so the switch stays right if changed in another tab.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[KEEP_TIMER_FOR_AUDIO_KEY])
      switchEl.setAttribute(
        'aria-checked',
        String(changes[KEEP_TIMER_FOR_AUDIO_KEY].newValue === true),
      );
  });
  try {
    const stored = await chrome.storage.local.get(KEEP_TIMER_FOR_AUDIO_KEY);
    switchEl.setAttribute(
      'aria-checked',
      String(stored[KEEP_TIMER_FOR_AUDIO_KEY] === true),
    );
  } catch (error) {
    console.error(error);
  }
  switchEl.disabled = false;
}
