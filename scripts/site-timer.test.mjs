import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import { transformWithOxc } from 'vite';

async function source(path) {
  return readFile(new URL('../' + path, import.meta.url), 'utf8');
}
async function load(path) {
  const { code } = await transformWithOxc(await source(path), path);
  return import(
    `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
  );
}
const { readTimer, settleTimer } = await load('src/shared/site-timer.ts');
const { blacklist, isBlacklisted } = await load('src/shared/blacklist.ts');
const backgroundSource = (await source('src/background.ts')).replace(
  /^import[\s\S]*?;\s*/gm,
  '',
);
const { code: backgroundCode } = await transformWithOxc(
  backgroundSource,
  'background.ts',
);
const extensionOrigin = 'chrome-extension://test';

function event() {
  const listeners = [];
  return {
    addListener: (fn) => listeners.push(fn),
    fire: (...args) => listeners.map((fn) => fn(...args)),
  };
}

async function harness({ local = {}, session = {}, now = 1000, tabs } = {}) {
  const state = {
    now,
    focused: true,
    windowId: 1,
    local,
    session,
    redirects: [],
    tabs: tabs ?? [
      {
        id: 1,
        windowId: 1,
        active: true,
        url: extensionOrigin + '/blocked.html?destination=https://youtube.com/',
      },
    ],
  };
  const storage = (data) => ({
    get: async (key) => ({ [key]: structuredClone(data[key]) }),
    set: async (values) => Object.assign(data, structuredClone(values)),
  });
  const chrome = {
    storage: { local: storage(local), session: storage(session) },
    runtime: {
      id: 'test',
      getURL: (path) => extensionOrigin + '/' + path,
      onInstalled: event(),
      onStartup: event(),
      onMessage: event(),
    },
    tabs: {
      query: async () => structuredClone(state.tabs),
      update: async (id, update) => {
        const tab = state.tabs.find((item) => item.id === id);
        if (!tab) throw new Error('Tab closed');
        Object.assign(tab, update);
        state.redirects.push({ id, ...update });
      },
      onActivated: event(),
      onUpdated: event(),
      onRemoved: event(),
    },
    windows: {
      getLastFocused: async () => ({
        id: state.windowId,
        focused: state.focused,
      }),
      onFocusChanged: event(),
    },
  };
  vm.runInNewContext(backgroundCode, {
    chrome,
    URL,
    Date: { now: () => state.now },
    console: { error() {} },
    DEFAULT_SETTINGS: { enabled: true },
    readTimer,
    settleTimer,
    isBlacklisted,
  });
  await new Promise((resolve) => setImmediate(resolve));
  const message = (request, tabId = 1, url) =>
    new Promise((resolve) => {
      const tab = state.tabs.find((item) => item.id === tabId);
      chrome.runtime.onMessage.fire(
        request,
        {
          id: 'test',
          frameId: 0,
          url: url ?? tab?.url,
          tab: structuredClone(tab),
        },
        resolve,
      );
    });
  const poll = (tabId = 1) => message({ type: 'get-site-timer' }, tabId);
  const start = (durationMs = 300000) =>
    message(
      {
        type: 'start-site-timer',
        durationMs,
        destination: 'https://youtube.com/',
      },
      1,
      extensionOrigin + '/blocked.html',
    );
  return { state, chrome, message, poll, start };
}

test('blacklist is scoped to exact sites and subdomains; manifest uses that same list', async () => {
  for (const url of [
    'https://youtube.com/',
    'https://www.youtube.com/watch?v=x',
    'https://old.reddit.com/',
  ])
    assert.equal(isBlacklisted(url), true);
  for (const url of [
    'https://youtube.com.example.com/',
    'https://example.com/',
    extensionOrigin + '/blocked.html',
    'invalid',
  ])
    assert.equal(isBlacklisted(url), false);
  const manifest = JSON.parse(await source('dist/manifest.json'));
  assert.deepEqual(
    manifest.content_scripts[0].matches,
    blacklist.flatMap((site) => [`http://*.${site}/*`, `https://*.${site}/*`]),
  );
});

test('button grants time before redirect; timer counts only the focused active blocked tab', async () => {
  const app = await harness();
  assert.equal((await app.start()).remainingMs, 300000);
  app.state.now += 20000; // Still on blocked.html: no time spent.
  assert.equal((await app.poll()).remainingMs, 300000);
  app.state.tabs[0].url = 'https://youtube.com/';
  let view = await app.poll();
  assert.equal(view.running, true);
  app.state.now += 10000;
  assert.equal((await app.poll()).remainingMs, 290000);
  app.state.tabs[0].active = false;
  app.state.tabs.push({
    id: 2,
    windowId: 1,
    active: true,
    url: 'https://example.com/',
  });
  app.chrome.tabs.onActivated.fire({ tabId: 2, windowId: 1 });
  await app.poll();
  app.state.now += 60000;
  view = await app.poll();
  assert.equal(view.remainingMs, 290000);
  assert.equal(view.running, false);
  assert.equal((await app.poll(2)).blocked, false);
  app.state.tabs[0].active = true;
  app.state.tabs[1].active = false;
  await app.poll();
  app.state.now += 5000;
  assert.equal((await app.poll()).remainingMs, 285000);
});

test('switching browser windows, losing focus, and simultaneous messages never double-count', async () => {
  const app = await harness();
  await app.start();
  app.state.tabs[0].url = 'https://youtube.com/';
  app.state.tabs.push({
    id: 2,
    windowId: 2,
    active: true,
    url: 'https://reddit.com/',
  });
  await app.poll();
  app.state.now += 10000;
  const replies = await Promise.all([app.poll(1), app.poll(2)]);
  assert.equal(replies[0].remainingMs, 290000);
  assert.equal(replies[1].remainingMs, 290000);
  assert.equal(replies[1].running, false);
  app.state.windowId = 2;
  app.chrome.windows.onFocusChanged.fire(2);
  assert.equal((await app.poll(2)).running, true);
  app.state.now += 5000;
  app.state.focused = false;
  app.chrome.windows.onFocusChanged.fire(-1);
  await app.poll(2);
  app.state.now += 120000;
  assert.equal((await app.poll(2)).remainingMs, 285000);
});

test('expiry redirects every blocked tab and another Continue starts a fresh allowance', async () => {
  const app = await harness();
  await app.start(2000);
  app.state.tabs[0].url = 'https://youtube.com/watch?v=test&list=abc';
  app.state.tabs.push({
    id: 2,
    windowId: 1,
    active: false,
    url: 'https://reddit.com/r/test/',
  });
  await app.poll();
  app.state.now += 2001;
  assert.equal((await app.poll()).remainingMs, 0);
  assert.equal(app.state.redirects.length, 2);
  assert.equal(
    new URL(app.state.redirects[0].url).searchParams.get('destination'),
    'https://youtube.com/watch?v=test&list=abc',
  );
  assert.equal((await app.start()).remainingMs, 300000);
});

test('refresh and worker restart preserve time; browser restart pauses offline time', async () => {
  const app = await harness();
  await app.start();
  app.state.tabs[0].url = 'https://youtube.com/';
  await app.poll();
  app.state.now += 10000;
  await app.poll();
  const resumed = await harness({
    local: app.state.local,
    session: app.state.session,
    now: app.state.now + 5000,
    tabs: app.state.tabs,
  });
  assert.equal((await resumed.poll()).remainingMs, 285000);
  const restarted = await harness({
    local: app.state.local,
    session: {},
    now: app.state.now + 86400000,
    tabs: app.state.tabs,
  });
  assert.equal((await restarted.poll()).remainingMs, 285000);
});

test('pages cannot grant themselves time and invalid durations are rejected', async () => {
  const app = await harness();
  const request = {
    type: 'start-site-timer',
    durationMs: 300000,
    destination: 'https://youtube.com/',
  };
  assert.equal(
    (await app.message(request, 1, 'https://youtube.com/')).ok,
    false,
  );
  for (const durationMs of [-1, 0, NaN, 86400001])
    assert.equal((await app.start(durationMs)).ok, false);
  assert.equal((await app.poll()).remainingMs, 0);
});

class Element {
  constructor() {
    this.children = [];
    this.style = {};
    this.parentNode = null;
    this.events = {};
  }
  append(...children) {
    for (const child of children) {
      child.remove();
      child.parentNode = this;
      this.children.push(child);
    }
  }
  remove() {
    if (this.parentNode)
      this.parentNode.children = this.parentNode.children.filter(
        (child) => child !== this,
      );
    this.parentNode = null;
  }
  attachShadow() {
    this.shadow = new Element();
    return this.shadow;
  }
  setAttribute() {}
  addEventListener(name, handler) {
    this.events[name] = handler;
  }
  after(child) {
    this.afterElement = child;
  }
}

test('Continue grants a duration without writing storage and handles failure', async () => {
  const code = (await source('dist/assets/blocked.js')).replace(
    /import\s*["'][^"']+["'];?/g,
    '',
  );
  for (const ok of [true, false]) {
    const button = new Element();
    const location = {
      search: '?destination=' + encodeURIComponent('https://youtube.com/'),
      href: 'blocked.html',
    };
    const values = {};
    vm.runInNewContext(code, {
      URLSearchParams,
      window: { location },
      document: {
        querySelector: () => button,
        createElement: () => new Element(),
      },
      chrome: {
        runtime: {
          sendMessage: async (message) => {
            assert.equal(location.href, 'blocked.html');
            assert.equal(message.durationMs, 300000);
            return { ok };
          },
        },
        storage: {
          local: { set: async (update) => Object.assign(values, update) },
        },
      },
    });
    await button.events.click();
    if (ok) {
      assert.equal(location.href, 'https://youtube.com/');
      assert.deepEqual(values, {});
    } else {
      assert.equal(location.href, 'blocked.html');
      assert.equal(button.disabled, false);
      assert.match(button.afterElement.textContent, /Could not start/);
    }
  }
});

test('built overlay shows only blocked sites and pauses the displayed countdown', async () => {
  let now = 0;
  let reply = { ok: true, remainingMs: 300000, running: true, blocked: true };
  const root = new Element();
  const docEvents = {};
  const winEvents = {};
  const intervals = [];
  const document = {
    documentElement: root,
    fullscreenElement: null,
    visibilityState: 'visible',
    createElement: () => new Element(),
    addEventListener: (name, handler) => {
      docEvents[name] = handler;
    },
  };
  vm.runInNewContext(await source('dist/assets/siteTimerOverlay.js'), {
    document,
    performance: { now: () => now },
    window: {
      addEventListener: (name, handler) => {
        winEvents[name] = handler;
      },
      setInterval: (handler, ms) => {
        intervals.push({ handler, ms });
        return intervals.length;
      },
      clearInterval() {},
    },
    chrome: {
      runtime: { id: 'test', sendMessage: async () => ({ ...reply }) },
    },
  });
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  await flush();
  const host = root.children[0];
  const [label, display] = host.shadow.children[1].children;
  assert.equal(display.textContent, '05:00');
  const render = intervals.find((item) => item.ms === 100).handler;
  const poll = intervals.find((item) => item.ms === 500).handler;
  now = 10000;
  render();
  assert.equal(display.textContent, '04:50');
  reply = { ...reply, remainingMs: 3600000 };
  poll();
  await flush();
  assert.equal(display.textContent, '01:00:00');
  assert.equal(display.hidden, false);
  reply = { ...reply, remainingMs: 9000 };
  poll();
  await flush();
  assert.equal(display.textContent, '00:09');
  assert.equal(display.style.color, '#ff5555');
  reply = { ...reply, remainingMs: 290000, running: false };
  winEvents.blur();
  await flush();
  assert.equal(label.textContent, 'PAUSED');
  assert.equal(display.hidden, true);
  assert.equal(label.hidden, false);
  now += 60000;
  render();
  assert.equal(display.textContent, '04:50');
  document.visibilityState = 'hidden';
  docEvents.visibilitychange();
  await flush();
  assert.equal(host.parentNode, null);
  document.visibilityState = 'visible';
  docEvents.visibilitychange();
  await flush();
  assert.equal(host.parentNode, root);
  host.remove();
  render();
  assert.equal(host.parentNode, root);
  document.fullscreenElement = new Element();
  docEvents.fullscreenchange();
  assert.equal(host.parentNode, document.fullscreenElement);
  reply = { ...reply, blocked: false };
  poll();
  await flush();
  assert.equal(host.parentNode, null);
});
