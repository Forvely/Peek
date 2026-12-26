// Off by default: the timer runs only for the blocked tab you're looking at.
// On: a blocked tab that's playing sound keeps it running in the background.
export const KEEP_TIMER_FOR_AUDIO_KEY = 'keepTimerForAudio';

// Off by default. On: YouTube uses time only while its tab plays sound.
export const YT_TIMER_ONLY_WITH_AUDIO_KEY = 'ytTimerOnlyWithAudio';

export function readKeepTimerForAudio(value: unknown): boolean {
  return value === true;
}

// Sound that's muted doesn't count: Chrome still reports such a tab as audible.
export function playsSound(tab: chrome.tabs.Tab): boolean {
  return tab.audible === true && tab.mutedInfo?.muted !== true;
}
