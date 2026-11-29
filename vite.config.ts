import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { blacklist } from './src/shared/blacklist.ts';

const entry = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  base: './',
  publicDir: false,
  plugins: [
    {
      name: 'extension-manifest',
      buildStart() {
        this.addWatchFile(entry('./public/manifest.json'));
      },
      generateBundle() {
        const manifest = JSON.parse(
          readFileSync(entry('./public/manifest.json'), 'utf8'),
        );
        manifest.content_scripts = [
          {
            matches: blacklist.flatMap((site) => [
              `http://*.${site}/*`,
              `https://*.${site}/*`,
            ]),
            js: ['assets/siteTimerOverlay.js'],
            run_at: 'document_idle',
          },
        ];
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
      },
      output: {
        entryFileNames: 'assets/[name].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
});
