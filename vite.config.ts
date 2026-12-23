import { fileURLToPath } from 'node:url';
import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { DEFAULT_BLACKLIST, sitePatterns } from './src/shared/blacklist.ts';

const entry = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// Entries the background worker registers as content scripts.
const CONTENT_SCRIPTS = [
  'siteTimerOverlay',
  'youtubeCleanup',
  'instagramCleanup',
];

export default defineConfig({
  base: './',
  publicDir: false,
  plugins: [
    {
      // All of an extension's content scripts on a page share one global scope,
      // and the minifier gives each script the same short top-level names (e, t,
      // l…), so they would overwrite each other's variables. Wrap each in its own.
      name: 'isolate-content-scripts',
      renderChunk(code, chunk) {
        if (chunk.isEntry && CONTENT_SCRIPTS.includes(chunk.name))
          return `(() => {\n${code}\n})();\n`;
        return null;
      },
    },
    {
      name: 'extension-manifest',
      buildStart() {
        this.addWatchFile(entry('./public/manifest.json'));
      },
      generateBundle() {
        // Icons keep fixed paths so the manifest and chrome.action.setIcon can name them.
        for (const icon of readdirSync(entry('./public/icons'))) {
          this.emitFile({
            type: 'asset',
            fileName: `icons/${icon}`,
            source: readFileSync(entry(`./public/icons/${icon}`)),
          });
        }
        const manifest = JSON.parse(
          readFileSync(entry('./public/manifest.json'), 'utf8'),
        );
        // The default sites get access up front; sites added later ask on the options page.
        // The background worker registers the overlay script for the current blacklist.
        manifest.host_permissions = DEFAULT_BLACKLIST.flatMap(sitePatterns);
        this.emitFile({
          type: 'asset',
          fileName: 'manifest.json',
          source: JSON.stringify(manifest, null, 2),
        });
      },
    },
  ],
  build: {
    sourcemap: false,
    rolldownOptions: {
      input: {
        popup: entry('./popup.html'),
        options: entry('./options.html'),
        blocked: entry('./blocked.html'),
        background: entry('./src/background.ts'),
        siteTimerOverlay: entry('./src/site-timer-overlay.ts'),
        youtubeCleanup: entry('./src/youtube-cleanup.ts'),
        instagramCleanup: entry('./src/instagram-cleanup.ts'),
      },
      output: {
        entryFileNames: 'assets/[name].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
});
