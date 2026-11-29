# Chrome Extension Starter

A minimal Chrome extension using Manifest V3, TypeScript, Vite, and plain HTML/CSS. Includes a popup, options page, background service worker, and typed local settings shared between views. Prettier handles formatting; strict TypeScript and a build verification script check the output.

## Blocking and active-site timer

Blacklisted sites redirect to `blocked.html`. Press **Continue to site** to grant the allowance declared by `const durationMs` in `src/blocked.ts` (currently five minutes). A countdown appears in the top left of blacklisted pages, including their subdomains. The allowance is shared across these sites and counts down only while a blacklisted tab is selected in the focused browser window. Switching to another site or application, or closing the tab, pauses it. At zero, blacklisted tabs redirect to the blocked page again.

The overlay fits its visible text, shows `mm:ss` or `hh:mm:ss` as needed, displays only **PAUSED** while paused, and turns the time red below ten seconds. The popup's **Clear timer** button resets the allowance and blocks the sites again.

The background worker saves remaining time in `chrome.storage.local`; `chrome.storage.session` tracks the active tab across worker restarts. Refreshing a page preserves the allowance, and time with the browser closed is not charged. The Continue button sends the duration to the worker, which handles timer storage; no absolute deadline is stored.

Edit `src/shared/blacklist.ts` to change the blacklist. The background worker imports this list, and Vite generates matching content-script entries in `dist/manifest.json` from it. Rebuild and reload the extension after changing the list. `src/site-timer-overlay.ts` implements the overlay with styles isolated from the page using shadow DOM.

After rebuilding, reload the extension at `chrome://extensions` and refresh existing blacklisted tabs to load the new overlay script. For a manual check, press Continue, spend a few seconds on YouTube or Reddit, switch away for a while, and return: the timer should resume from the saved remaining time. Run `npm run check` for formatting, type, build, and automated timer checks.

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
4. Pin the extension, open its popup, and try the saved setting or **Open settings** button.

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

`check` verifies formatting, TypeScript, production bundling, manifest/package version alignment, and referenced output assets. Browser behavior should also be checked manually: toggle the setting, reopen the popup, verify persistence, and confirm changes propagate between open views. Inspect the background worker via the extension card's service worker link.

## Project layout

```text
public/manifest.json           Base manifest; Vite adds blacklist content scripts
src/background.ts             Blocking and active-tab timer service worker
src/blocked.ts                Continue button and starting allowance
src/site-timer-overlay.ts     Countdown content script
src/shared/blacklist.ts       Shared blacklist for blocking and the build
src/shared/site-timer.ts      Timer state and elapsed-time calculation
src/popup.ts                  Popup entry
src/options.ts                Options page entry
src/shared/settings.ts        Typed chrome.storage.local helpers
src/shared/settings-view.ts   Shared settings controls
src/styles.css                Shared styles
popup.html / options.html     Extension pages
scripts/verify-build.mjs      Built extension checks
vite.config.ts                Multiple entries and stable worker filename
dist/                         Generated extension; load this in Chrome
```

## Extend the starter

Rename the extension in `public/manifest.json` and `package.json`. Keep their versions aligned. The extension uses `storage` and `tabs` permissions; content-script access is scoped to the shared blacklist. The popup's enabled switch remains the starter's sample preference and does not control the blocking timer. Never place secrets in extension code: all bundled files are accessible to users.

For a Chrome Web Store release, add original PNG icons (16, 32, 48, and 128 pixels), reference them in the manifest, and prepare the store listing and required disclosures. Run `npm run check`, then ZIP the **contents** of `dist` with `manifest.json` at the archive root. This starter does not publish automatically.

## References

- [Chrome manifest reference](https://developer.chrome.com/docs/extensions/reference/manifest)
- [Extension service workers](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers)
- [Vite build guide](https://vite.dev/guide/build)
