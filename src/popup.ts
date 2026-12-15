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
    })) as { ok: boolean; remainingMs?: number };
    if (!reply?.ok || !timeLeft || !timeNote) return;
    const remaining = reply.remainingMs ?? 0;
    timeLeft.textContent = formatTime(remaining);
    // The popup is never the active blocked tab, so time left here is not being spent.
    timeNote.textContent =
      remaining === 0 ? 'Blocked sites are closed' : 'left on blocked sites';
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
