import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';

const root = resolve('dist');
const manifest = JSON.parse(
  await readFile(resolve(root, 'manifest.json'), 'utf8'),
);
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
assert.equal(manifest.manifest_version, 3);
assert.equal(
  manifest.version,
  pkg.version,
  'Package and manifest versions must match',
);
assert.equal(manifest.background.type, 'module');
const sourceManifest = JSON.parse(
  await readFile('public/manifest.json', 'utf8'),
);
assert.deepEqual(manifest.permissions, sourceManifest.permissions);

async function verifyAsset(path) {
  const absolute = resolve(root, path.replace(/^\//, ''));
  assert.ok(absolute.startsWith(root + sep), `Asset outside dist: ${path}`);
  await access(absolute);
}

await verifyAsset(manifest.background.service_worker);
for (const icon of [
  ...Object.values(manifest.icons),
  ...Object.values(manifest.action.default_icon),
  ...['paused', 'running', 'low', 'empty'].flatMap((state) => [
    `icons/toolbar-${state}-16.png`,
    `icons/toolbar-${state}-32.png`,
  ]),
])
  await verifyAsset(icon);
// The background worker registers this overlay at runtime, so it is not in the manifest.
for (const script of ['assets/siteTimerOverlay.js']) {
  await verifyAsset(script);
  const code = await readFile(resolve(root, script), 'utf8');
  new (await import('node:vm')).Script(code);
}
assert.ok(manifest.host_permissions?.length, 'Default sites need host access');
for (const page of [
  manifest.action.default_popup,
  manifest.options_ui.page,
  'blocked.html',
]) {
  await verifyAsset(page);
  const html = await readFile(resolve(root, page), 'utf8');
  assert.ok(
    !/<script(?![^>]*\bsrc=)[^>]*>/i.test(html),
    'Inline scripts violate extension CSP',
  );
  const assets = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)];
  assert.ok(assets.length > 0, `No bundled assets in ${page}`);
  for (const [, asset] of assets) await verifyAsset(asset);
}
console.log(
  'Verified Manifest V3, versions, permissions, pages, and bundled assets.',
);
