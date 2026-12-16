// Tabs closed when the site timer ran out, one group per time it ran out.
export const SAVED_TABS_KEY = 'savedTabs';

// Options-page switches. Saving is on by default; bare homepages
// (youtube.com, reddit.com) are left out unless asked for.
export const SAVE_TABS_KEY = 'saveTabs';
export const SAVE_HOMEPAGES_KEY = 'saveHomepages';

export interface SaveTabSettings {
  saveTabs: boolean;
  saveHomepages: boolean;
}

export function readSaveTabSettings(
  values: Record<string, unknown>,
): SaveTabSettings {
  return {
    saveTabs: values[SAVE_TABS_KEY] !== false,
    saveHomepages: values[SAVE_HOMEPAGES_KEY] === true,
  };
}

export interface SavedTab {
  url: string;
  title: string;
  favIconUrl?: string;
}

export interface SavedTabGroup {
  id: string;
  closedAt: number;
  tabs: SavedTab[];
}

export function readSavedTabs(value: unknown): SavedTabGroup[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((group): SavedTabGroup[] => {
    if (
      !group ||
      typeof group !== 'object' ||
      typeof group.id !== 'string' ||
      typeof group.closedAt !== 'number' ||
      !Array.isArray(group.tabs)
    )
      return [];
    const tabs = (group.tabs as unknown[]).flatMap((tab): SavedTab[] => {
      if (!tab || typeof tab !== 'object') return [];
      const { url, title, favIconUrl } = tab as Partial<SavedTab>;
      if (typeof url !== 'string') return [];
      return [
        {
          url,
          title: typeof title === 'string' && title ? title : url,
          ...(typeof favIconUrl === 'string' ? { favIconUrl } : {}),
        },
      ];
    });
    return tabs.length
      ? [{ id: group.id, closedAt: group.closedAt, tabs }]
      : [];
  });
}

export async function loadSavedTabs(): Promise<SavedTabGroup[]> {
  return readSavedTabs(
    (await chrome.storage.local.get(SAVED_TABS_KEY))[SAVED_TABS_KEY],
  );
}

export async function addSavedTabGroup(tabs: SavedTab[]) {
  const groups = await loadSavedTabs();
  const now = Date.now();
  groups.unshift({
    id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
    closedAt: now,
    tabs,
  });
  await chrome.storage.local.set({ [SAVED_TABS_KEY]: groups });
}

export async function removeSavedTabGroup(id: string) {
  const groups = await loadSavedTabs();
  await chrome.storage.local.set({
    [SAVED_TABS_KEY]: groups.filter((group) => group.id !== id),
  });
}

export function timeAgo(then: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}
