// Hides parts of YouTube, the way Unhook does: one stylesheet whose rules only
// apply while a matching attribute is on <html>, and the attributes follow the
// switches in storage, so changes apply to open tabs without a reload.
// Registered by the background worker on youtube.com while YouTube is blocked.
// Content scripts can't import, and the options page shares the key module, so
// the build would split it into a chunk. Keep these in step with
// src/shared/youtube-cleanup.ts by hand.
const YT_HIDE_SHORTS_KEY = 'ytHideShorts';
const YOUTUBE_CLEANUP_KEYS = [
  YT_HIDE_SHORTS_KEY,
  'ytHideHomeFeed',
  'ytHideSidebar',
] as const;

const ATTRS: Record<(typeof YOUTUBE_CLEANUP_KEYS)[number], string> = {
  ytHideShorts: 'peek-hide-shorts',
  ytHideHomeFeed: 'peek-hide-home',
  ytHideSidebar: 'peek-hide-sidebar',
};

const shorts = 'html[peek-hide-shorts]';
const home = 'html[peek-hide-home] ytd-browse[page-subtype="home"]';
const sidebar = 'html[peek-hide-sidebar] ytd-watch-flexy';
const shortLink = ':has(a[href^="/shorts/"])';

const css = `
  /* Shorts shelves, single Shorts in feeds and search, the guide entry and the channel tab. */
  ${shorts} ytd-reel-shelf-renderer,
  ${shorts} ytd-rich-shelf-renderer[is-shorts],
  ${shorts} ytd-rich-section-renderer:has(ytd-rich-shelf-renderer[is-shorts]),
  ${shorts} grid-shelf-view-model${shortLink},
  ${shorts} ytm-shorts-lockup-view-model,
  ${shorts} ytm-shorts-lockup-view-model-v2,
  ${shorts} ytd-rich-item-renderer${shortLink},
  ${shorts} ytd-video-renderer${shortLink},
  ${shorts} ytd-grid-video-renderer${shortLink},
  ${shorts} ytd-compact-video-renderer${shortLink},
  ${shorts} yt-lockup-view-model${shortLink},
  ${shorts} ytd-guide-entry-renderer:has(a[href="/shorts/"]),
  ${shorts} ytd-mini-guide-entry-renderer:has(a[href="/shorts/"]),
  ${shorts} ytd-guide-entry-renderer:has(a[title="Shorts"]),
  ${shorts} ytd-mini-guide-entry-renderer[aria-label="Shorts"],
  ${shorts} yt-tab-shape[tab-title="Shorts"],
  ${shorts} ytd-pivot-bar-item-renderer:has([title="Shorts"]),
  /* The home page feed and its topic chips. */
  ${home} ytd-rich-grid-renderer,
  ${home} #header,
  ${home} #chips-wrapper,
  /* Suggested videos beside (or, on narrow windows, below) the player. */
  ${sidebar} #related,
  ${sidebar} ytd-watch-next-secondary-results-renderer {
    display: none !important;
  }
`;

const style = document.createElement('style');
style.id = 'peek-youtube-cleanup';
style.textContent = css;
// At document_start there is no <head> yet; <html> takes the style just as well.
(document.head ?? document.documentElement).append(style);

let hideShorts = false;

function apply(values: Record<string, unknown>) {
  for (const key of YOUTUBE_CLEANUP_KEYS) {
    if (!(key in values)) continue;
    document.documentElement.toggleAttribute(ATTRS[key], values[key] === true);
    if (key === YT_HIDE_SHORTS_KEY) hideShorts = values[key] === true;
  }
  leaveShorts();
}

// With Shorts hidden, a Shorts link opens in the normal player instead.
function leaveShorts() {
  if (!hideShorts) return;
  const id = location.pathname.match(/^\/shorts\/([\w-]+)/)?.[1];
  if (id) location.replace(`/watch?v=${id}`);
}

chrome.storage.local
  .get([...YOUTUBE_CLEANUP_KEYS])
  .then((values) =>
    apply(
      Object.fromEntries(
        YOUTUBE_CLEANUP_KEYS.map((key) => [key, values[key] ?? false]),
      ),
    ),
  )
  .catch(console.error);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  const values: Record<string, unknown> = {};
  for (const key of YOUTUBE_CLEANUP_KEYS)
    if (changes[key]) values[key] = changes[key].newValue;
  if (Object.keys(values).length) apply(values);
});

// YouTube is a single-page app: clicking a Short doesn't load a new page.
document.addEventListener('yt-navigate-finish', leaveShorts);
