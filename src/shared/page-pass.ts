// One-page pass: opens a single YouTube video or Reddit post in one tab while
// everything else stays blocked. Asked for on the block page, granted and
// enforced by the background worker.

// Whether the block page offers passes, per site. Set in that site's section of
// the options page; on by default.
export const PAGE_PASS_ON_KEYS = {
  video: 'ytPagePass',
  post: 'redditPagePass',
} as const;
export function readPagePassOn(value: unknown): boolean {
  return value !== false;
}

// Tab id -> page key, in chrome.storage.session so a browser restart ends them.
export const PAGE_PASSES_KEY = 'pagePasses';
export type PagePasses = Record<string, string>;

export interface SinglePage {
  key: string; // "<noun>:<id>", the same for every URL of one video or post.
  noun: keyof typeof PAGE_PASS_ON_KEYS;
}

const YOUTUBE_HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com'];

// The one video or post a URL shows; null for homepages, channels, subreddits,
// search, share links and anything else.
export function singlePage(url: string | undefined): SinglePage | null {
  if (!url || !URL.canParse(url)) return null;
  const { protocol, hostname, pathname, searchParams } = new URL(url);
  if (protocol !== 'https:' && protocol !== 'http:') return null;
  const host = hostname.replace(/\.$/, '');

  if (host === 'reddit.com' || host.endsWith('.reddit.com')) {
    const id = /^\/r\/[^/]+\/comments\/([a-z0-9]+)(?:\/|$)/i.exec(
      pathname,
    )?.[1];
    return id ? { key: `post:${id.toLowerCase()}`, noun: 'post' } : null;
  }

  let id: string | null | undefined;
  if (host === 'youtu.be') id = pathname.split('/')[1];
  else if (YOUTUBE_HOSTS.includes(host))
    id =
      pathname === '/watch'
        ? searchParams.get('v')
        : /^\/shorts\/([^/]+)/.exec(pathname)?.[1];
  return id && /^[\w-]{11}$/.test(id)
    ? { key: `video:${id}`, noun: 'video' }
    : null;
}

export const MIN_PASS_REASON = 10;

// Runs of spaces count once, so padding can't stand in for a reason.
export function passReasonLength(reason: string): number {
  return reason.replace(/\s+/g, ' ').trim().length;
}

export function passReasonMet(reason: unknown): boolean {
  return (
    typeof reason === 'string' && passReasonLength(reason) >= MIN_PASS_REASON
  );
}
