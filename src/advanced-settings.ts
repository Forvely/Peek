import { mountAllowList } from './allow-list';
import {
  BLACKLIST_KEY,
  isBlacklisted,
  readBlacklist,
  setBlacklist,
} from './shared/blacklist';
import {
  CHANNELS_KEY,
  channelLabel,
  lookupChannel,
  parseChannelInput,
  readChannels,
} from './shared/channels';
import type { Channel } from './shared/channels';
import {
  SUBREDDITS_KEY,
  parseSubredditInput,
  readSubreddits,
  subredditLabel,
} from './shared/subreddits';
import type { Subreddit } from './shared/subreddits';

async function parseChannel(
  text: string,
  say: (message: string) => void,
): Promise<Channel | string> {
  const parsed = parseChannelInput(text);
  if (parsed.kind === 'handle') return { handle: parsed.handle };
  if (parsed.kind === 'old-link')
    return "That link doesn't include the channel's @name. Open one of the channel's videos and paste that link instead.";
  if (parsed.kind === 'invalid')
    return 'Paste a YouTube channel link, like https://www.youtube.com/@lagrangebuilds.';
  say('Looking up the channel…');
  try {
    return await lookupChannel(parsed.url);
  } catch {
    return "Couldn't find that video's channel. Check the link, or paste the channel link instead.";
  }
}

async function parseSubreddit(text: string): Promise<Subreddit | string> {
  const parsed = parseSubredditInput(text);
  if (parsed.kind === 'name') return { name: parsed.name };
  if (parsed.kind === 'short-link')
    return "redd.it links don't say which subreddit a post is in. Open the post and paste the link from the address bar.";
  return 'Paste a subreddit link, like https://www.reddit.com/r/learnprogramming.';
}

// How long the panel takes to close; the CSS transitions on .advanced match it.
const CLOSE_MS = 320;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

// An "Advanced settings" button that shows and hides the panel it controls.
// Opening grows the panel while its sections drop in one by one (styles.css);
// closing plays it back and hides the panel once it's done.
export function mountDisclosure(toggle: HTMLButtonElement, panel: HTMLElement) {
  let hideTimer: number | undefined;
  const setOpen = (open: boolean) => {
    toggle.setAttribute('aria-expanded', String(open));
    clearTimeout(hideTimer);
    if (open) {
      // Number the shown sections so each drops in a little after the last.
      let index = 0;
      for (const section of panel.querySelectorAll<HTMLElement>(
        ':scope > section',
      ))
        section.style.setProperty('--i', String(section.hidden ? 0 : index++));
      panel.hidden = false;
      // Lay out the closed state first, so the opening transitions run.
      void panel.offsetHeight;
      panel.classList.add('open');
    } else {
      panel.classList.remove('open');
      hideTimer = window.setTimeout(
        () => (panel.hidden = true),
        reducedMotion.matches ? 0 : CLOSE_MS,
      );
    }
  };
  toggle.addEventListener('click', () =>
    setOpen(toggle.getAttribute('aria-expanded') !== 'true'),
  );
  return setOpen;
}

// Advanced settings holds one allow list per blocked site, each shown only while
// its site is blocked, and the saved-tabs switches, which are always there.
export async function mountAdvancedSettings(): Promise<void> {
  const toggle = document.querySelector<HTMLButtonElement>(
    '.advanced-toggle[aria-controls="advanced"]',
  );
  const panel = document.querySelector<HTMLElement>('#advanced');
  const channels = document.querySelector<HTMLElement>('.channels');
  const subreddits = document.querySelector<HTMLElement>('.subreddits');
  if (!toggle || !panel || !channels || !subreddits)
    throw new Error('Advanced settings controls are missing.');

  mountDisclosure(toggle, panel);

  const sections: [HTMLElement, string][] = [
    [channels, 'https://www.youtube.com/'],
    [subreddits, 'https://www.reddit.com/'],
  ];
  const showFor = (domains: unknown) => {
    setBlacklist(readBlacklist(domains));
    for (const [section, site] of sections)
      section.hidden = !isBlacklisted(site);
  };

  // The Domains field saves straight to storage; follow it so lists appear or hide live.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[BLACKLIST_KEY])
      showFor(changes[BLACKLIST_KEY].newValue);
  });
  try {
    showFor((await chrome.storage.local.get(BLACKLIST_KEY))[BLACKLIST_KEY]);
  } catch (error) {
    console.error(error);
  }

  await Promise.all([
    mountAllowList<Channel>({
      section: channels,
      storageKey: CHANNELS_KEY,
      noun: 'channels',
      read: readChannels,
      id: (channel) => channel.handle,
      label: channelLabel,
      parse: parseChannel,
      // A video lookup adds the display name to a handle typed earlier.
      merge: (existing, incoming) => {
        if (!incoming.name || existing.name) return false;
        existing.name = incoming.name;
        return true;
      },
    }),
    mountAllowList<Subreddit>({
      section: subreddits,
      storageKey: SUBREDDITS_KEY,
      noun: 'subreddits',
      read: readSubreddits,
      id: (subreddit) => subreddit.name,
      label: subredditLabel,
      parse: parseSubreddit,
    }),
  ]);
}
