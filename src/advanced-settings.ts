import { setRevealed } from './reveal';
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

// An "Advanced settings" button that shows and hides the panel it controls,
// with the opening animation from reveal.ts.
export function mountDisclosure(toggle: HTMLButtonElement, panel: HTMLElement) {
  const setOpen = (open: boolean) => {
    toggle.setAttribute('aria-expanded', String(open));
    setRevealed(panel, open);
  };
  toggle.addEventListener('click', () =>
    setOpen(toggle.getAttribute('aria-expanded') !== 'true'),
  );
  return setOpen;
}

// Advanced settings holds one dropdown per site with its own settings, each shown
// only while that site is blocked, and the saved-tabs switches, which are always there.
export async function mountAdvancedSettings(): Promise<void> {
  const toggle = document.querySelector<HTMLButtonElement>(
    '.advanced-toggle[aria-controls="advanced"]',
  );
  const panel = document.querySelector<HTMLElement>('#advanced');
  const channels = document.querySelector<HTMLElement>('.channels');
  const subreddits = document.querySelector<HTMLElement>('.subreddits');
  const instagram = document.querySelector<HTMLElement>('.instagram');
  if (!toggle || !panel || !channels || !subreddits || !instagram)
    throw new Error('Advanced settings controls are missing.');

  mountDisclosure(toggle, panel);

  const sections: [HTMLElement, string][] = [
    [channels, 'https://www.youtube.com/'],
    [subreddits, 'https://www.reddit.com/'],
    [instagram, 'https://www.instagram.com/'],
  ];
  for (const [section] of sections)
    mountDisclosure(
      section.querySelector<HTMLButtonElement>('.advanced-toggle')!,
      section.querySelector<HTMLElement>('.advanced')!,
    );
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
