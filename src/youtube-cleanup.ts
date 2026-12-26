// Hides parts of YouTube, the way Unhook does: one stylesheet whose rules only
// apply while a matching attribute is on <html>, and the attributes follow the
// switches in storage, so changes apply to open tabs without a reload.
// Registered by the background worker on youtube.com while YouTube is blocked.
// Content scripts can't import, and the options page shares the key module, so
// the build would split it into a chunk. Keep these in step with
// src/shared/youtube-cleanup.ts by hand, and the channel list with
// src/shared/channels.ts and DEFAULT_WHITELIST in src/shared/blacklist.ts.
const YT_HIDE_SHORTS_KEY = 'ytHideShorts';
const CHANNELS_KEY = 'channels';
const DEFAULT_CHANNELS = [{ handle: 'kenforrest' }];
const YOUTUBE_CLEANUP_KEYS = [
  YT_HIDE_SHORTS_KEY,
  'ytHideHomeFeed',
  'ytHomeAllowedChannels',
  'ytHideSidebar',
] as const;

const ATTRS: Record<(typeof YOUTUBE_CLEANUP_KEYS)[number], string> = {
  ytHideShorts: 'peek-hide-shorts',
  ytHideHomeFeed: 'peek-hide-home',
  ytHomeAllowedChannels: 'peek-home-allowed',
  ytHideSidebar: 'peek-hide-sidebar',
};

const shorts = 'html[peek-hide-shorts]';
const homePage = 'ytd-browse[page-subtype="home"]';
const home = `html[peek-hide-home]:not([peek-home-allowed]) ${homePage}`;
const homeAllowed = `html[peek-hide-home][peek-home-allowed] ${homePage}`;
// Hidden cards leave the page short, so YouTube would keep loading more of them
// without end. The feed stops once this many cards have been checked.
const HOME_CARD_LIMIT = 200;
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
  /* The home page feed with only allowed channels; checkHomeCards() marks those
     cards. Shelves (Shorts, news, games) and the banner ad go too. */
  ${homeAllowed} ytd-rich-item-renderer:not([peek-allowed]),
  ${homeAllowed} ytd-rich-section-renderer:has(ytd-rich-shelf-renderer),
  ${homeAllowed} #masthead-ad,
  ${homeAllowed} #contents:has(> ytd-rich-item-renderer:nth-of-type(${HOME_CARD_LIMIT})) > ytd-continuation-item-renderer,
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
  watchHome();
}

// With Shorts hidden, a Shorts link opens in the normal player instead.
function leaveShorts() {
  if (!hideShorts) return;
  const id = location.pathname.match(/^\/shorts\/([\w-]+)/)?.[1];
  if (id) location.replace(`/watch?v=${id}`);
}

// Home page cards from allowed channels get a peek-allowed attribute, which the
// stylesheet shows; every other card stays hidden, also while it is looked up.
let allowedHandles = new Set<string>();
// Channel handle by video ID, for cards that don't link to an @handle; null while
// the lookup runs and when it fails.
const lookedUp = new Map<string, string | null>();

function setChannels(value: unknown) {
  const channels: unknown[] = Array.isArray(value) ? value : DEFAULT_CHANNELS;
  allowedHandles = new Set(
    channels.flatMap((channel) => {
      const handle = (channel as { handle?: unknown } | null)?.handle;
      return typeof handle === 'string' ? [handle.toLowerCase()] : [];
    }),
  );
}

function handleIn(path: string | null): string | null {
  const raw = path?.match(/^\/@([^/?#]+)/)?.[1];
  if (!raw) return null;
  try {
    return decodeURIComponent(raw).toLowerCase();
  } catch {
    return null;
  }
}

// YouTube's own public lookup, the one the background worker uses.
async function lookUp(videoId: string) {
  lookedUp.set(videoId, null);
  try {
    const video = encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`,
    );
    const response = await fetch(`/oembed?format=json&url=${video}`);
    if (!response.ok) return;
    const { author_url } = (await response.json()) as { author_url: string };
    lookedUp.set(videoId, handleIn(new URL(author_url).pathname));
    checkHomeCards();
  } catch (error) {
    console.error(error);
  }
}

function isAllowedCard(card: Element): boolean {
  const links = [...card.querySelectorAll('a[href^="/@"]')];
  if (links.length)
    return links.some((link) =>
      allowedHandles.has(handleIn(link.getAttribute('href')) ?? ''),
    );
  const videoId = card
    .querySelector('a[href^="/watch?"]')
    ?.getAttribute('href')
    ?.match(/[?&]v=([\w-]+)/)?.[1];
  if (!videoId || !allowedHandles.size) return false;
  if (!lookedUp.has(videoId)) void lookUp(videoId);
  return allowedHandles.has(lookedUp.get(videoId) ?? '');
}

function checkHomeCards() {
  for (const card of document.querySelectorAll(
    `${homeAllowed} ytd-rich-item-renderer`,
  ))
    card.toggleAttribute('peek-allowed', isAllowedCard(card));
}

// YouTube loads cards while you scroll and reuses them for other videos.
const homeObserver = new MutationObserver(checkHomeCards);
function watchHome() {
  homeObserver.disconnect();
  if (
    !document.documentElement.matches('[peek-hide-home][peek-home-allowed]') ||
    location.pathname !== '/'
  )
    return;
  homeObserver.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributeFilter: ['href', 'page-subtype'],
  });
  checkHomeCards();
}

chrome.storage.local
  .get([...YOUTUBE_CLEANUP_KEYS, CHANNELS_KEY])
  .then((values) => {
    setChannels(values[CHANNELS_KEY]);
    apply(
      Object.fromEntries(
        YOUTUBE_CLEANUP_KEYS.map((key) => [key, values[key] ?? false]),
      ),
    );
  })
  .catch(console.error);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes[CHANNELS_KEY]) {
    setChannels(changes[CHANNELS_KEY].newValue);
    checkHomeCards();
  }
  const values: Record<string, unknown> = {};
  for (const key of YOUTUBE_CLEANUP_KEYS)
    if (changes[key]) values[key] = changes[key].newValue;
  if (Object.keys(values).length) apply(values);
});

// YouTube is a single-page app: clicking a Short doesn't load a new page.
document.addEventListener('yt-navigate-finish', () => {
  leaveShorts();
  watchHome();
});
