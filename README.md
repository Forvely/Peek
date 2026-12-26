# Peek

Peek blocks distracting sites and gives you a short allowance that only counts down while you are looking. It is a Manifest V3 Chrome extension built with TypeScript, Vite, and plain HTML/CSS. Prettier handles formatting; strict TypeScript, automated tests, and a build verification script check the output.

## Blocking and active-site timer

Blocked sites redirect to `blocked.html`. Press **Continue to site** to get one visit: five minutes by default, set from 1 to 120 under **Time per visit** on the options page. Other tabs waiting on the block page, such as restored ones, open at the same time. The time is shared by all blocked sites and counts down only while a blocked tab is selected in the focused browser window. Switching to another site or application, or closing the tab, pauses it.

A countdown appears in the top left of blocked pages. It shows `mm:ss` or `hh:mm:ss`, says **Paused** while paused, and turns the time red below ten seconds.

At zero, the blocked tabs are closed and saved as a group that the popup's **Saved tabs** can restore. Saving can be turned off, and bare homepages are only saved if you ask for it. The popup's **Clear timer** button ends the visit early and does the same.

Under the blocked websites card's **Advanced settings**, **Keep the timer going while a blocked tab plays audio** (off by default, stored as `keepTimerForAudio`) lets a blocked tab that is playing sound keep the timer running after you switch to another tab or app. Muted tabs don't count. An alarm wakes the worker when the time runs out, since a background tab doesn't poll the timer.

In the **YouTube** dropdown there, **Timer stops when video is paused** (off by default, stored as `ytTimerOnlyWithAudio`) makes YouTube use time only while its tab plays sound. Browsing YouTube without a video playing, and muted videos, use no time. Other blocked sites count down as usual.

Under the timer card's **Advanced settings**, **Clear unused time** (never by default, stored as `timerResetHours`) ends a visit once its leftover time has gone unused for 1 to 24 hours, including time with the browser closed. This also ends a lock-in session. There you can also limit blocking to certain days and hours. Outside them every site opens as usual and no time is used. **Remind me to drink water and go to bed** (on by default, 23:00 to 05:00, stored as `lateNight`) makes the block page lead with a reminder to drink some water and go to bed during those hours.

The background worker saves remaining time in `chrome.storage.local`; `chrome.storage.session` tracks the active tab across worker restarts. Refreshing a page keeps the time left, and time with the browser closed is not charged. No absolute deadline is stored.

## Blocking methods

Extra hurdles, set on the options page. All are off by default and they stack.

| Method           | What it does                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------- |
| Forced wait      | Continue unlocks after a countdown that can grow with each use that day                     |
| Typed commitment | You type a set sentence, or a reason of your own, before Continue unlocks                   |
| Daily pass cap   | 1 to 10 visits a day, shared by all blocked sites                                           |
| Cooldown         | After a visit ends, no new visit for 5 to 480 minutes                                       |
| Lock-in session  | You pick the visit's length, and only **Clear timer** ends it early                         |
| Locked settings  | The options page is locked while a visit has time left, or always, with a wait to unlock it |

The background worker enforces the pass cap, cooldown and lock-in. Forced wait and typed commitment are enforced by the block page. None of them stop you from disabling the extension in `chrome://extensions`.

## One-page pass

When the blocked link is a single YouTube video or Reddit post, the block page also offers **Just this video** or **Just this post**. Type a reason of at least 10 characters, with a counter below the field, and that page opens. There is no wait and no daily limit: it works during a cooldown, with no passes left, and with forced wait or typed commitment on.

- Only that page opens, only in that tab. The homepage, search, other videos or posts, autoplay of the next video, and links opened in a new tab stay blocked.
- It survives a refresh and URL changes within the same video or post, such as timestamps and comment links. It ends when the tab is closed or goes to any other page, and when the browser restarts.
- It doesn't use or start a visit, so no countdown shows, and the page is not closed or saved when a visit's time runs out.
- Each site has its own switch in its section of the blocked websites card's **Advanced settings**, both on by default: **Open a single video** under YouTube (stored as `ytPagePass`) and **Open a single post** under Reddit (`redditPagePass`). Turning one off also blocks that site's pages already open with a pass.
- The reason is checked but not stored, and settings and allow lists don't change.

`singlePage()` in `src/shared/page-pass.ts` decides what counts: the video ID in `youtube.com/watch?v=`, `youtu.be/` and `/shorts/` links, and the post ID in `/r/<sub>/comments/<id>/` links. Homepages, channels, subreddits, search and Reddit `/s/` share links get no pass. The background worker grants the pass, keeps it per tab in `chrome.storage.session` (`pagePasses`), and checks it on every URL change, including those made without loading a page.

## Blocked sites and site access

The blocked domains are edited on the options page and saved in `chrome.storage.local`; no rebuild is needed. A domain also blocks its subdomains. `DEFAULT_BLACKLIST` in `src/shared/blacklist.ts` (youtube.com and reddit.com) is used until the list is first saved.

`sitePatterns()` in the same file turns a domain into the match patterns used everywhere a site needs access:

- At build time, `vite.config.ts` writes the default sites into the manifest's `host_permissions`, so they work on install.
- When you add a domain on the options page, Chrome asks for access to that site. If you decline, the site is still blocked, but the countdown can't show there.
- While running, the background worker registers the countdown overlay with `chrome.scripting` for every blocked domain, and re-registers it whenever the list changes.

`isBlacklisted()` checks URLs against the same rule (the site and its subdomains, over http and https). Keep the two in step if you change either. `src/site-timer-overlay.ts` implements the overlay with styles isolated from the page using shadow DOM.

## Allowed channels and subreddits

Under **Advanced settings** on the options page you can allow single YouTube channels and subreddits while their site stays blocked. Each site has its own dropdown there, shown only while youtube.com or reddit.com is blocked. Paste a channel link, a video link, or an `@handle`; paste a subreddit link or `r/name`. The popup also offers **Always allow this channel** or **Always allow this subreddit** on a matching page.

Subreddits are matched from the URL alone. Channels are matched by looking up a video's channel through YouTube's public oEmbed endpoint, which needs no API key. The lists are stored under the `channels` and `subreddits` keys.

## Hiding parts of YouTube

Under the allowed channels, **Hide on YouTube** has three switches, all off by default: **Hide Shorts**, **Hide home feed** and **Hide video sidebar**. They work like the Unhook extension: a content script injects one stylesheet at page start whose rules apply only while a matching attribute is on `<html>`, and it sets those attributes from storage, so a switch takes effect in open YouTube tabs without a reload. With Shorts hidden, `/shorts/` links are sent to the normal player. The background worker registers the script only while youtube.com is blocked, the same rule as the switches. They are stored under `ytHideShorts`, `ytHideHomeFeed` and `ytHideSidebar`.

While **Hide home feed** is on, **Show allowed channels** appears under it (off by default, stored as `ytHomeAllowedChannels`). It brings the feed back with only videos from the allowed channels. It filters what YouTube recommends, so it can't add videos YouTube didn't put in the feed, and it stops loading after 200 checked cards. A card is matched by its `/@handle` link, or through the oEmbed lookup when it has none. Opening the home page still needs a visit while YouTube is blocked.

## Blocking Instagram Reels

While instagram.com is blocked, **Advanced settings** also has an **Instagram** dropdown with one switch, **Block Reels**, off by default and stored under `igHideReels`. `src/instagram-cleanup.ts` works the same way as the YouTube script: it hides the Reels tab in the menu and on profiles, and sends `/reels/`, `/reel/` and `/<name>/reel/` pages to the Instagram home page.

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
src/background.ts             Blocking, timer, tab saving, overlay registration
src/blocked.ts                Block page: Continue and its hurdles
src/page-pass-offer.ts        Block page: Just this video / Just this post
src/site-timer-overlay.ts     Countdown overlay content script
src/youtube-cleanup.ts        Content script that hides Shorts, home feed, sidebar
src/instagram-cleanup.ts      Content script that blocks Reels
src/shared/                   One module per setting, plus URL matching and timer math
src/popup.ts                  Time left, allow-this-page card, saved tabs
src/options.ts                Options page entry and theme toggle
src/*-setting.ts              One file per options page control
src/blocking-methods.ts       Behaviour of the blocking method controls
src/domain-tags.ts            Blocked domains field and site access requests
src/advanced-settings.ts      Advanced settings panel
src/allow-list.ts             Shared tag field for the allow lists
src/styles.css                Shared styles
popup.html / options.html / blocked.html   Extension pages
docs/                         Feature ideas
identity/                     Logo, icon sources, palette, and identity guide
scripts/site-timer.test.mjs   Automated tests
scripts/verify-build.mjs      Built extension checks
vite.config.ts                Multiple entries, stable worker filename, icons
dist/                         Generated extension; load this in Chrome
```

## Permissions and release

Keep the versions in `public/manifest.json` and `package.json` aligned. The extension uses the `storage`, `tabs`, `scripting`, and `alarms` permissions. Site access is granted for the default sites at install and requested per domain afterwards through `optional_host_permissions`. Never place secrets in extension code: all bundled files are accessible to users.

Icons live in `public/icons/` (sources and the identity guide in `identity/`). For a Chrome Web Store release, prepare the store listing and required disclosures. Run `npm run check`, then ZIP the **contents** of `dist` with `manifest.json` at the archive root. Nothing publishes automatically.

## References

- [Chrome manifest reference](https://developer.chrome.com/docs/extensions/reference/manifest)
- [Extension service workers](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers)
- [Vite build guide](https://vite.dev/guide/build)
