export interface Settings {
  enabled: boolean;
}

export const DEFAULT_SETTINGS: Readonly<Settings> = { enabled: true };

export async function readSettings(): Promise<Settings> {
  const values = await chrome.storage.local.get('enabled');
  return {
    enabled:
      typeof values.enabled === 'boolean'
        ? values.enabled
        : DEFAULT_SETTINGS.enabled,
  };
}

export async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set(settings);
}
