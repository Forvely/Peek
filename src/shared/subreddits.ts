// Subreddits that stay open while the rest of Reddit is blocked, and don't use time.
// Stored in chrome.storage.local; edited on the options page and from the popup.
import { subredditOf } from './blacklist';

export const SUBREDDITS_KEY = 'subreddits';

export interface Subreddit {
  name: string; // Lowercase, without "r/".
}

// Reddit names are 2–21 letters, digits or underscores.
const NAME = /^[a-z0-9_]{2,21}$/;

export function readSubreddits(value: unknown): Subreddit[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => {
    const name = (item as { name?: unknown } | null)?.name;
    return typeof name === 'string' && NAME.test(name) ? [{ name }] : [];
  });
}

export type SubredditInput =
  { kind: 'name'; name: string } | { kind: 'short-link' } | { kind: 'invalid' };

// Reads what someone pasted: a subreddit or post link, "r/name" or a bare name.
export function parseSubredditInput(raw: string): SubredditInput {
  const text = raw.trim();
  if (!text) return { kind: 'invalid' };
  const bare = text
    .replace(/^\/?r\//i, '')
    .replace(/\/$/, '')
    .toLowerCase();
  if (!text.includes('.') && NAME.test(bare))
    return { kind: 'name', name: bare };
  const url = /^[a-z]+:\/\//i.test(text) ? text : `https://${text}`;
  const name = subredditOf(url);
  if (name) return { kind: 'name', name };
  // redd.it links only name a post, not where it was posted.
  if (/^(https?:\/\/)?(www\.)?redd\.it\//i.test(text))
    return { kind: 'short-link' };
  return { kind: 'invalid' };
}

export function subredditLabel(subreddit: Subreddit): string {
  return `r/${subreddit.name}`;
}
