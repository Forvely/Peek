# Chrome Extension Starter

A minimal Chrome extension using Manifest V3, TypeScript, Vite, and plain HTML/CSS. Includes a popup, options page, background service worker, and typed local settings shared between views. Prettier handles formatting; strict TypeScript and a build verification script check the output.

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
public/manifest.json           Chrome manifest, copied to dist
src/background.ts             Module service worker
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

Rename the extension in `public/manifest.json` and `package.json`. Keep their versions aligned. The enabled switch is an example preference; consult it when adding your extension's behavior. Add content scripts and narrowly scoped host permissions when a feature needs access to websites. Only `storage` permission is requested by this starter. Never place secrets in extension code: all bundled files are accessible to users.

For a Chrome Web Store release, add original PNG icons (16, 32, 48, and 128 pixels), reference them in the manifest, and prepare the store listing and required disclosures. Run `npm run check`, then ZIP the **contents** of `dist` with `manifest.json` at the archive root. This starter does not publish automatically.

## References

- [Chrome manifest reference](https://developer.chrome.com/docs/extensions/reference/manifest)
- [Extension service workers](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers)
- [Vite build guide](https://vite.dev/guide/build)
