// YouTube channels whose videos are never blocked and never use time.
// Stored in chrome.storage.local; edited on the options page and from the popup.
import { DEFAULT_WHITELIST } from './blacklist';

export const CHANNELS_KEY = 'channels';

export interface Channel {
  handle: string; // Lowercase, without the leading "@".
  name?: string; // Display name, when it came from a video lookup.
}

// Used until the user saves a list, so the earlier hard-coded entry keeps working.
export const DEFAULT_CHANNELS: readonly Channel[] = DEFAULT_WHITELIST.map(
  (handle) => ({ handle }),
);

// YouTube handles are 3–30 letters, digits, dots, hyphens or underscores.
const HANDLE = /^[\p{L}\p{N}._-]{3,30}$/u;
const YOUTUBE_HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com'];

export function readChannels(value: unknown): Channel[] {
  if (!Array.isArray(value)) return DEFAULT_CHANNELS.map((c) => ({ ...c }));
  return value.flatMap((item: unknown) => {
    if (!item || typeof item !== 'object') return [];
    const { handle, name } = item as { handle?: unknown; name?: unknown };
    if (typeof handle !== 'string' || !HANDLE.test(handle)) return [];
    return [typeof name === 'string' && name ? { handle, name } : { handle }];
  });
}

export function cleanHandle(raw: string): string | null {
  const handle = raw.trim().replace(/^@/, '').toLowerCase();
  return HANDLE.test(handle) ? handle : null;
}

function parseUrl(raw: string): URL | null {
  const text = raw.trim();
  try {
    return new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
}

function youtubeHost(url: URL): boolean {
  return YOUTUBE_HOSTS.includes(url.hostname.replace(/\.$/, '').toLowerCase());
}

// A single video page, which YouTube's oEmbed lookup can resolve to its channel.
export function isVideoUrl(raw: string | undefined): boolean {
  if (!raw) return false;
  const url = parseUrl(raw);
  if (!url || !/^https?:$/.test(url.protocol)) return false;
  if (url.hostname.replace(/\.$/, '').toLowerCase() === 'youtu.be')
    return url.pathname.length > 1;
  if (!youtubeHost(url)) return false;
  return (
    (url.pathname === '/watch' && url.searchParams.has('v')) ||
    /^\/(shorts|live)\/[^/]+/.test(url.pathname)
  );
}

export type ChannelInput =
  | { kind: 'handle'; handle: string }
  | { kind: 'video'; url: string }
  | { kind: 'old-link' }
  | { kind: 'invalid' };

// Reads what someone pasted: a channel link, an @handle, or a video link.
export function parseChannelInput(raw: string): ChannelInput {
  const text = raw.trim();
  if (!text) return { kind: 'invalid' };
  if (!text.includes('/') && !text.includes('.')) {
    const handle = cleanHandle(text);
    return handle ? { kind: 'handle', handle } : { kind: 'invalid' };
  }
  const url = parseUrl(text);
  if (!url) return { kind: 'invalid' };
  if (isVideoUrl(url.href)) return { kind: 'video', url: url.href };
  if (!youtubeHost(url)) return { kind: 'invalid' };
  const first = decodeURIComponent(url.pathname.split('/')[1] ?? '');
  if (first.startsWith('@')) {
    const handle = cleanHandle(first);
    return handle ? { kind: 'handle', handle } : { kind: 'invalid' };
  }
  // /channel/UC…, /c/name and /user/name links don't contain the handle.
  if (['channel', 'c', 'user'].includes(first)) return { kind: 'old-link' };
  return { kind: 'invalid' };
}

export function channelLabel(channel: Channel): string {
  return channel.name
    ? `${channel.name} · @${channel.handle}`
    : `@${channel.handle}`;
}

// Asks the background worker, which already has access to YouTube's lookup.
export async function lookupChannel(url: string): Promise<Channel> {
  const reply = (await chrome.runtime.sendMessage({
    type: 'lookup-channel',
    url,
  })) as { ok: boolean; handle?: string; name?: string } | undefined;
  if (!reply?.ok || !reply.handle) throw new Error('Lookup failed.');
  return reply.name
    ? { handle: reply.handle, name: reply.name }
    : { handle: reply.handle };
}
