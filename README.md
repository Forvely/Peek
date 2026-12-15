# Peek

Peek blocks distracting sites and gives you a short allowance that only counts down while you are looking. It is a Manifest V3 Chrome extension built with TypeScript, Vite, and plain HTML/CSS. Prettier handles formatting; strict TypeScript, automated tests, and a build verification script check the output.

## Blocking and active-site timer

Blacklisted sites redirect to `blocked.html`. Press **Continue to site** to grant the allowance declared by `const durationMs` in `src/blocked.ts` (currently five minutes). A countdown appears in the top left of blacklisted pages, including their subdomains. The allowance is shared across these sites and counts down only while a blacklisted tab is selected in the focused browser window. Switching to another site or application, or closing the tab, pauses it. At zero, blacklisted tabs redirect to the blocked page again.

The overlay fits its visible text, shows `mm:ss` or `hh:mm:ss` as needed, displays only **PAUSED** while paused, and turns the time red below ten seconds. The popup's **Clear timer** button resets the allowance and blocks the sites again.

The background worker saves remaining time in `chrome.storage.local`; `chrome.storage.session` tracks the active tab across worker restarts. Refreshing a page preserves the allowance, and time with the browser closed is not charged. The Continue button sends the duration to the worker, which handles timer storage; no absolute deadline is stored.

## Blocked sites and site access

The blocked domains are edited on the options page and saved in `chrome.storage.local`; no rebuild is needed. A domain also blocks its subdomains. `DEFAULT_BLACKLIST` in `src/shared/blacklist.ts` (youtube.com and reddit.com) is used until the list is first saved.

`sitePatterns()` in the same file turns a domain into the match patterns used everywhere a site needs access:

- At build time, `vite.config.ts` writes the default sites into the manifest's `host_permissions`, so they work on install.
- When you add a domain on the options page, Chrome asks for access to that site. If you decline, the site is still blocked, but the countdown can't show there.
- While running, the background worker registers the countdown overlay with `chrome.scripting` for every blocked domain, and re-registers it whenever the list changes.

`isBlacklisted()` checks URLs against the same rule (the site and its subdomains, over http and https). Keep the two in step if you change either. `src/site-timer-overlay.ts` implements the overlay with styles isolated from the page using shadow DOM.

## Allowed channels and subreddits

Under **Advanced settings** on the options page you can allow single YouTube channels and subreddits while their site stays blocked. Each list appears only while youtube.com or reddit.com is blocked. Paste a channel link, a video link, or an `@handle`; paste a subreddit link or `r/name`. The popup also offers **Always allow this channel** or **Always allow this subreddit** on a matching page.

Subreddits are matched from the URL alone. Channels are matched by looking up a video's channel through YouTube's public oEmbed endpoint, which needs no API key. The lists are stored under the `channels` and `subreddits` keys.

## Checking it by hand

After rebuilding, reload the extension at `chrome://extensions`. For a manual check, press Continue, spend a few seconds on YouTube or Reddit, switch away for a while, and return: the timer should resume from the saved remaining time. Run `npm run check` for formatting, type, build, and automated timer checks.

## Prerequisites

- Node.js 20.19+ on the 20.x line, or 22.12+; a current LTS release is recommended.
- npm and Google Chrome.

## Install and run

```sh
npm ci
npm run build
```

1. Open `chrome://extensions` in Chrome.
2. Enable **Developer mode**.
3. Choose **Load unpacked** and select this project's `dist` directory.
4. Pin the extension, open a blocked site, press **Continue to site**, and open the popup to see the time left.

## Development

```sh
npm run dev
```

This watches files and rebuilds the extension into `dist`. After changes, click **Reload** on the extension card in `chrome://extensions`, then reopen the popup or options page. This uses bundled local code rather than a Vite development server. Manifest changes also require reloading the extension. Stop the watcher before creating a production build.

```sh
npm run typecheck
npm run format
npm run check
```

`check` verifies formatting, TypeScript, the automated tests, production bundling, manifest/package version alignment, and referenced output assets including the toolbar icons. Browser behavior should also be checked manually: add and remove a domain, allow a channel from the popup, and confirm the options page and popup stay in step. Inspect the background worker via the extension card's service worker link.

## Project layout

```text
public/manifest.json           Base manifest; Vite adds host access for the default sites
public/icons/                 Toolbar and store icons
src/background.ts             Blocking, timer, overlay registration, toolbar icon state
src/blocked.ts                Continue button and starting allowance
src/site-timer-overlay.ts     Countdown overlay content script
src/shared/blacklist.ts       Blocked domains, site patterns, channel and subreddit matching
src/shared/channels.ts        YouTube channel list and input parsing
src/shared/subreddits.ts      Subreddit list and input parsing
src/shared/site-timer.ts      Timer state and elapsed-time calculation
src/popup.ts                  Time left and the allow-this-page card
src/options.ts                Options page entry and theme toggle
src/domain-tags.ts            Blocked domains field and site access requests
src/advanced-settings.ts      Advanced settings panel
src/allow-list.ts             Shared tag field for the allow lists
src/styles.css                Shared styles
popup.html / options.html / blocked.html   Extension pages
identity/                     Logo, icon sources, palette, and identity guide
scripts/site-timer.test.mjs   Automated tests
scripts/verify-build.mjs      Built extension checks
vite.config.ts                Multiple entries, stable worker filename, icons
dist/                         Generated extension; load this in Chrome
```

## Permissions and release

Keep the versions in `public/manifest.json` and `package.json` aligned. The extension uses the `storage`, `tabs`, and `scripting` permissions. Site access is granted for the default sites at install and requested per domain afterwards through `optional_host_permissions`. Never place secrets in extension code: all bundled files are accessible to users.

Icons live in `public/icons/` (sources and the identity guide in `identity/`). For a Chrome Web Store release, prepare the store listing and required disclosures. Run `npm run check`, then ZIP the **contents** of `dist` with `manifest.json` at the archive root. Nothing publishes automatically.

## References

- [Chrome manifest reference](https://developer.chrome.com/docs/extensions/reference/manifest)
- [Extension service workers](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers)
- [Vite build guide](https://vite.dev/guide/build)
