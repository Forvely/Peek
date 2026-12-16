// The blacklist lives in chrome.storage.local and is edited on the options page.
// Until the user saves a list, these defaults apply (Vite also grants them host access).
export const DEFAULT_BLACKLIST: readonly string[] = [
  'youtube.com',
  'reddit.com',
];
export const BLACKLIST_KEY = 'domains';
// Channel handles from chrome.storage.local (see shared/channels.ts), set by the worker.
// Until the worker loads the saved list, the default channel applies.
export const DEFAULT_WHITELIST: readonly string[] = ['kenforrest'];
let whitelist: readonly string[] = DEFAULT_WHITELIST;

export function setWhitelist(handles: readonly string[]): void {
  whitelist = handles;
}

let blacklist: readonly string[] = DEFAULT_BLACKLIST;

export function readBlacklist(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [...DEFAULT_BLACKLIST];
}

export function getBlacklist(): readonly string[] {
  return blacklist;
}

export function setBlacklist(sites: readonly string[]): void {
  blacklist = sites;
}

// Match patterns for a site and all its subdomains, used for host access and the overlay.
export function sitePatterns(site: string): string[] {
  return [`http://*.${site}/*`, `https://*.${site}/*`];
}

export function isBlacklisted(url: string | undefined): boolean {
  return blacklistedSite(url) !== null;
}

// The blacklist entry a URL falls under, or null.
export function blacklistedSite(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    // "youtube.com." is the same site as "youtube.com"; drop the trailing dot.
    const host = parsed.hostname.replace(/\.$/, '');
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')
      return null;
    return (
      blacklist.find((site) => host === site || host.endsWith('.' + site)) ??
      null
    );
  } catch {
    return null;
  }
}

async function fetchChannel(
  videoUrl: string,
): Promise<{ handle: string; name: string }> {
  const endpoint = new URL('https://www.youtube.com/oembed');
  endpoint.searchParams.set('url', videoUrl);
  endpoint.searchParams.set('format', 'json');

  const response = await fetch(endpoint, { signal: AbortSignal.timeout(5000) });

  if (!response.ok) {
    throw new Error('Could not retrieve video details.');
  }

  const data = await response.json();
  if (typeof data?.author_url !== 'string') {
    throw new Error('Video details did not include a channel URL.');
  }
  const channelUrl = new URL(data.author_url);
  if (
    !['https:', 'http:'].includes(channelUrl.protocol) ||
    !['www.youtube.com', 'youtube.com'].includes(channelUrl.hostname) ||
    !/^\/@[^/]+\/?$/.test(channelUrl.pathname)
  )
    throw new Error('Video details did not include a YouTube channel handle.');
  const handle = decodeURIComponent(channelUrl.pathname.split('/')[1]!)
    .slice(1)
    .toLowerCase();
  const name = typeof data.author_name === 'string' ? data.author_name : '';
  return { handle, name };
}

const channelLookups = new Map<
  string,
  { expiresAt: number; result: Promise<{ handle: string; name: string }> }
>();

// Channel of a YouTube video, cached per URL for five minutes.
export function getChannel(
  url: string,
): Promise<{ handle: string; name: string }> {
  let lookup = channelLookups.get(url);
  if (!lookup || lookup.expiresAt <= Date.now()) {
    if (channelLookups.size >= 100)
      channelLookups.delete(channelLookups.keys().next().value!);
    lookup = {
      expiresAt: Date.now() + 5 * 60 * 1000,
      result: fetchChannel(url),
    };
    channelLookups.set(url, lookup);
    lookup.result.catch(() => channelLookups.delete(url));
  }
  return lookup.result;
}

// Subreddit names (lowercase, without "r/"), set by the worker from chrome.storage.local.
let allowedSubreddits: readonly string[] = [];

export function setAllowedSubreddits(names: readonly string[]): void {
  allowedSubreddits = names;
}

// The subreddit a Reddit URL is in, from its /r/<name> path; null for anything else.
export function subredditOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/\.$/, '').toLowerCase();
    if (
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
      (host !== 'reddit.com' && !host.endsWith('.reddit.com'))
    )
      return null;
    const match = /^\/r\/([A-Za-z0-9_]{2,21})(?:\/|$)/.exec(parsed.pathname);
    return match ? match[1]!.toLowerCase() : null;
  } catch {
    return null;
  }
}

export async function isWhitelisted(url: string | undefined): Promise<boolean> {
  if (!url) return false;
  // Subreddits match on the URL alone, with no lookup.
  const subreddit = subredditOf(url);
  if (subreddit) return allowedSubreddits.includes(subreddit);
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/\.$/, '');
    if (
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
      !['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(host)
    )
      return false;

    // Cache metadata, not whitelist decisions: edits to the list take effect immediately.
    const channelHandle = (await getChannel(url)).handle;
    return whitelist.some(
      (channel) =>
        channel.trim().replace(/^@/, '').toLowerCase() === channelHandle,
    );
  } catch {
    channelLookups.delete(url);
    return false;
  }
}
