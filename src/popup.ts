import './styles.css';
import {
  BLACKLIST_KEY,
  isBlacklisted,
  readBlacklist,
  setBlacklist,
  subredditOf,
} from './shared/blacklist';
import {
  CHANNELS_KEY,
  channelLabel,
  isVideoUrl,
  lookupChannel,
  readChannels,
} from './shared/channels';
import {
  SUBREDDITS_KEY,
  readSubreddits,
  subredditLabel,
} from './shared/subreddits';
import {
  SAVED_TABS_KEY,
  loadSavedTabs,
  removeSavedTabGroup,
  timeAgo,
} from './shared/saved-tabs';
import type { SavedTabGroup } from './shared/saved-tabs';

const timeLeft = document.querySelector<HTMLElement>('#time-left');
const timeNote = document.querySelector<HTMLElement>('#time-note');
const status = document.querySelector<HTMLElement>('#status');

function formatTime(ms: number) {
  const seconds = Math.ceil(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

async function showTimer() {
  try {
    const reply = (await chrome.runtime.sendMessage({
      type: 'get-site-timer',
    })) as { ok: boolean; remainingMs?: number; locked?: boolean };
    if (!reply?.ok || !timeLeft || !timeNote) return;
    const remaining = reply.remainingMs ?? 0;
    timeLeft.textContent = formatTime(remaining);
    // The popup is never the active blocked tab, so time left here is not being spent.
    timeNote.textContent =
      remaining === 0
        ? 'Blocked sites are closed'
        : reply.locked
          ? "left on blocked sites. You're locked in, so it can't be cleared."
          : 'left on blocked sites';
    const clear = document.querySelector<HTMLButtonElement>('#clear-timer');
    if (clear) clear.disabled = reply.locked === true;
  } catch (error) {
    console.error(error);
  }
}

document.querySelector('#open-options')?.addEventListener('click', () => {
  void chrome.runtime.openOptionsPage().catch((error: unknown) => {
    if (status) status.textContent = 'Could not open settings. Try again.';
    console.error(error);
  });
});

document.querySelector('#clear-timer')?.addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'reset-site-timer' });
  await showTimer();
});

void showTimer();

interface AllowOffer {
  key: string; // Storage key of the list.
  id: string; // Handle or subreddit name.
  item: object; // What gets saved.
  label: string;
  noun: string; // "channel" or "subreddit".
  rest: string; // "YouTube" or "Reddit".
  content: string; // "videos" or "posts".
}

// What the current tab could be allowed as: a YouTube video's channel or a subreddit.
// Only while that site is blocked, since otherwise there is nothing to make an exception for.
async function findOffer(url: string | undefined): Promise<AllowOffer | null> {
  const subreddit = subredditOf(url);
  if (subreddit && isBlacklisted('https://www.reddit.com/'))
    return {
      key: SUBREDDITS_KEY,
      id: subreddit,
      item: { name: subreddit },
      label: subredditLabel({ name: subreddit }),
      noun: 'subreddit',
      rest: 'Reddit',
      content: 'posts',
    };
  if (isVideoUrl(url) && isBlacklisted('https://www.youtube.com/')) {
    const channel = await lookupChannel(url!);
    return {
      key: CHANNELS_KEY,
      id: channel.handle,
      item: channel,
      label: channelLabel(channel),
      noun: 'channel',
      rest: 'YouTube',
      content: 'videos',
    };
  }
  return null;
}

const readers: Record<
  string,
  (value: unknown) => { id: string; item: object }[]
> = {
  [CHANNELS_KEY]: (value) =>
    readChannels(value).map((item) => ({ id: item.handle, item })),
  [SUBREDDITS_KEY]: (value) =>
    readSubreddits(value).map((item) => ({ id: item.name, item })),
};

async function showAllowOffer() {
  const card = document.querySelector<HTMLElement>('#channel-card');
  const name = document.querySelector<HTMLElement>('#channel-name');
  const state = document.querySelector<HTMLElement>('#channel-state');
  const toggle = document.querySelector<HTMLButtonElement>('#channel-toggle');
  if (!card || !name || !state || !toggle) return;

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  setBlacklist(
    readBlacklist(
      (await chrome.storage.local.get(BLACKLIST_KEY))[BLACKLIST_KEY],
    ),
  );
  let offer: AllowOffer | null;
  try {
    offer = await findOffer(tab?.url);
  } catch {
    return;
  }
  if (!offer) return;
  const { key, id, noun } = offer;
  const load = async () =>
    readers[key]!((await chrome.storage.local.get(key))[key]);
  let entries = await load();

  const draw = () => {
    const allowed = entries.some((entry) => entry.id === id);
    name.textContent = offer.label;
    state.textContent = allowed
      ? `This ${noun}'s ${offer.content} stay open and don't use your time.`
      : `This ${noun} is blocked, like the rest of the site.`;
    toggle.textContent = allowed
      ? `Stop allowing this ${noun}`
      : `Always allow this ${noun}`;
    toggle.className = allowed ? 'quiet' : '';
    card.hidden = false;
  };

  toggle.addEventListener('click', async () => {
    toggle.disabled = true;
    try {
      // Re-read so a change made on the options page meanwhile isn't lost.
      entries = await load();
      entries = entries.some((entry) => entry.id === id)
        ? entries.filter((entry) => entry.id !== id)
        : [...entries, { id, item: offer.item }];
      await chrome.storage.local.set({
        [key]: entries.map((entry) => entry.item),
      });
      draw();
    } catch (error) {
      if (status) status.textContent = 'Could not save. Try again.';
      console.error(error);
    } finally {
      toggle.disabled = false;
    }
  });
  draw();
}

void showAllowOffer().catch(console.error);

// Saved tabs: groups of tabs closed when the timer ran out, newest first.
const savedToggle =
  document.querySelector<HTMLButtonElement>('#saved-tabs-toggle');
const savedPanel = document.querySelector<HTMLElement>('#saved-tabs');
const savedList = document.querySelector<HTMLUListElement>('#saved-list');
const savedEmpty = document.querySelector<HTMLElement>('#saved-empty');
const savedCount = document.querySelector<HTMLElement>('#saved-count');

// A button that stays disabled while its action runs and reports a failure.
function actionButton(
  text: string,
  subject: string,
  failure: string,
  action: () => Promise<void>,
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  button.setAttribute('aria-label', `${text} ${subject}`);
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      await action();
    } catch (error) {
      if (status) status.textContent = failure;
      console.error(error);
      button.disabled = false;
    }
  });
  return button;
}

function favicon(url: string): HTMLImageElement {
  const icon = document.createElement('img');
  icon.src = url;
  icon.alt = '';
  icon.width = icon.height = 14;
  icon.addEventListener('error', () => icon.remove());
  return icon;
}

// Groups the user has opened, so a redraw after a storage change keeps them open.
const openGroups = new Set<string>();

function renderGroup(group: SavedTabGroup): HTMLLIElement {
  const item = document.createElement('li');
  item.className = 'saved-group';
  const row = document.createElement('div');
  row.className = 'saved-row';

  // The summary is a button that opens the list of the group's tabs below it.
  const info = document.createElement('button');
  info.type = 'button';
  info.className = 'saved-info';
  const count = group.tabs.length;
  const label = `${count} ${count === 1 ? 'tab' : 'tabs'}`;
  const closed = `closed ${timeAgo(group.closedAt)}`;
  const heading = document.createElement('span');
  heading.className = 'saved-heading';
  heading.textContent = `C${closed.slice(1)}`;
  heading.title = new Date(group.closedAt).toLocaleString();

  const titles = document.createElement('span');
  titles.className = 'saved-titles';
  for (const tab of group.tabs.slice(0, 4))
    if (tab.favIconUrl) titles.append(favicon(tab.favIconUrl));
  titles.append(`${label} · ${group.tabs.map((tab) => tab.title).join(', ')}`);
  info.append(heading, titles);

  const drawer = document.createElement('div');
  drawer.className = 'saved-drawer';
  drawer.id = `saved-drawer-${group.id}`;
  const list = document.createElement('ul');
  list.className = 'saved-tab-list';
  for (const tab of group.tabs) {
    const line = document.createElement('li');
    line.title = tab.url;
    if (tab.favIconUrl) line.append(favicon(tab.favIconUrl));
    line.append(tab.title);
    list.append(line);
  }
  drawer.append(list);

  const setOpen = (open: boolean) => {
    info.setAttribute('aria-expanded', String(open));
    item.classList.toggle('open', open);
    drawer.inert = !open;
    if (open) openGroups.add(group.id);
    else openGroups.delete(group.id);
  };
  info.setAttribute('aria-controls', drawer.id);
  info.addEventListener('click', () =>
    setOpen(info.getAttribute('aria-expanded') !== 'true'),
  );
  setOpen(openGroups.has(group.id));

  const restore = actionButton(
    'Restore',
    `${label} ${closed}`,
    'Could not restore the tabs. Try again.',
    async () => {
      // Focusing a tab closes the popup, so open them all in the background,
      // forget the group, and only then switch to the first one.
      const opened: chrome.tabs.Tab[] = [];
      for (const tab of group.tabs)
        opened.push(await chrome.tabs.create({ url: tab.url, active: false }));
      await removeSavedTabGroup(group.id);
      if (opened[0]?.id !== undefined)
        await chrome.tabs.update(opened[0].id, { active: true });
    },
  );
  const remove = actionButton(
    'Delete',
    `${label} ${closed}`,
    'Could not delete. Try again.',
    () => removeSavedTabGroup(group.id),
  );
  remove.className = 'quiet';

  const buttons = document.createElement('div');
  buttons.className = 'saved-buttons';
  buttons.append(restore, remove);
  row.append(info, buttons);
  item.append(row, drawer);
  return item;
}

async function showSavedTabs() {
  if (!savedList || !savedEmpty || !savedCount) return;
  const groups = await loadSavedTabs();
  savedCount.textContent = groups.length ? String(groups.length) : '';
  savedEmpty.hidden = groups.length > 0;
  savedList.replaceChildren(...groups.map(renderGroup));
  if (clearSaved) clearSaved.hidden = groups.length === 0;
}

// Dev builds only: save the blocked tabs open now, as when time runs out.
const devSave = document.querySelector<HTMLButtonElement>('#dev-save-tabs');
if (devSave && import.meta.env.MODE === 'development') {
  devSave.hidden = false;
  devSave.addEventListener('click', () => {
    void chrome.runtime.sendMessage({ type: 'dev-save-tabs' });
  });
}

// Clearing everything can't be undone, so it takes a second click to confirm.
const clearSaved = document.querySelector<HTMLButtonElement>('#clear-saved');
const resetClear = () => {
  if (clearSaved) clearSaved.textContent = 'Clear all';
};
clearSaved?.addEventListener('blur', resetClear);
clearSaved?.addEventListener('click', async () => {
  if (clearSaved.textContent !== 'Click again to clear') {
    clearSaved.textContent = 'Click again to clear';
    return;
  }
  clearSaved.disabled = true;
  try {
    await chrome.storage.local.remove(SAVED_TABS_KEY);
    resetClear();
  } catch (error) {
    if (status) status.textContent = 'Could not clear. Try again.';
    console.error(error);
  }
  clearSaved.disabled = false;
});

savedToggle?.addEventListener('click', () => {
  if (!savedPanel) return;
  savedPanel.hidden = !savedPanel.hidden;
  savedToggle.setAttribute('aria-expanded', String(!savedPanel.hidden));
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[SAVED_TABS_KEY]) void showSavedTabs();
});

void showSavedTabs().catch(console.error);
