import { DEFAULT_SETTINGS } from './shared/settings';

// Register listeners at module scope: Chrome can suspend and restart this worker.
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    void chrome.storage.local.set(DEFAULT_SETTINGS).catch(console.error);
  }
});
