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
const {
  BLACKLIST_KEY,
  DEFAULT_BLACKLIST,
  getBlacklist,
  isBlacklisted,
  isWhitelisted,
  readBlacklist,
  setAllowedSubreddits,
  setBlacklist,
  sitePatterns,
} = await load('src/shared/blacklist.ts');
// channels.ts imports blacklist.ts; drop that import and pass the one value it uses.
const channelsCode = (await source('src/shared/channels.ts')).replace(
  /^import[\s\S]*?;\s*/gm,
  "const DEFAULT_WHITELIST = ['kenforrest'];\n",
);
const { CHANNELS_KEY, isVideoUrl, readChannels } = await import(
  `data:text/javascript;base64,${Buffer.from((await transformWithOxc(channelsCode, 'channels.ts')).code).toString('base64')}`
);
// subreddits.ts imports subredditOf from blacklist.ts; pass the real one in.
const { SUBREDDITS_KEY, readSubreddits } = await import(
  `data:text/javascript;base64,${Buffer.from(
    (
      await transformWithOxc(
        (await source('src/shared/subreddits.ts')).replace(
          /^import[\s\S]*?;\s*/gm,
          'const subredditOf = () => null;\n',
        ),
        'subreddits.ts',
      )
    ).code,
  ).toString('base64')}`
);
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

async function harness({
  local = {},
  session = {},
  now = 1000,
  tabs,
  whitelisted = [],
} = {}) {
  const state = {
    now,
    focused: true,
    windowId: 1,
    local,
    session,
    redirects: [],
    overlay: null,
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
    // Like chrome.storage, accepts one key or a list of keys.
    get: async (keys) =>
      Object.fromEntries(
        [].concat(keys).map((key) => [key, structuredClone(data[key])]),
      ),
    set: async (values) => Object.assign(data, structuredClone(values)),
  });
  const chrome = {
    storage: {
      local: storage(local),
      session: storage(session),
      onChanged: event(),
    },
    scripting: {
      getRegisteredContentScripts: async () =>
        state.overlay ? [structuredClone(state.overlay)] : [],
      unregisterContentScripts: async () => {
        state.overlay = null;
      },
      registerContentScripts: async ([script]) => {
        if (state.overlay) throw new Error('Duplicate script ID');
        state.overlay = structuredClone(script);
      },
    },
    runtime: {
      id: 'test',
      getURL: (path) => extensionOrigin + '/' + path,
      onInstalled: event(),
      onStartup: event(),
      onMessage: event(),
    },
    tabs: {
      query: async () => structuredClone(state.tabs),
      get: async (id) => {
        const tab = state.tabs.find((item) => item.id === id);
        if (!tab) throw new Error('No tab with id');
        return structuredClone(tab);
      },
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
    readTimer,
    settleTimer,
    BLACKLIST_KEY,
    getBlacklist,
    isBlacklisted,
    readBlacklist,
    setBlacklist,
    sitePatterns,
    CHANNELS_KEY,
    isVideoUrl,
    readChannels,
    setWhitelist() {},
    SUBREDDITS_KEY,
    readSubreddits,
    setAllowedSubreddits() {},
    getChannel: async () => ({ handle: 'test', name: 'Test' }),
    // Stubbed so tests never reach YouTube; the real lookup is in blacklist.ts.
    isWhitelisted: async (url) => whitelisted.includes(url),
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

test('blacklist is scoped to exact sites and subdomains; manifest grants the defaults', async () => {
  for (const url of [
    'https://youtube.com/',
    'https://www.youtube.com/watch?v=x',
    'https://old.reddit.com/',
    'https://youtube.com./',
    'https://www.youtube.com./watch?v=x',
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
  assert.equal(manifest.content_scripts, undefined);
  assert.deepEqual(
    manifest.host_permissions,
    DEFAULT_BLACKLIST.flatMap((site) => [
      `http://*.${site}/*`,
      `https://*.${site}/*`,
    ]),
  );
});

test('the stored blacklist replaces the defaults and updates live', async () => {
  const app = await harness({
    tabs: [{ id: 1, windowId: 1, active: true, url: 'https://example.com/' }],
  });
  await app.poll();
  assert.deepEqual(
    app.state.overlay.matches,
    DEFAULT_BLACKLIST.flatMap(sitePatterns),
  );
  assert.equal((await app.poll()).blocked, false);

  // Saving from the options page: the open tab is blocked and the overlay follows.
  app.state.local[BLACKLIST_KEY] = ['example.com'];
  app.chrome.storage.onChanged.fire(
    { [BLACKLIST_KEY]: { newValue: ['example.com'] } },
    'local',
  );
  assert.equal((await app.poll()).blocked, true);
  assert.deepEqual(
    app.state.redirects.map((item) => item.id),
    [1],
  );
  assert.deepEqual(app.state.overlay.matches, sitePatterns('example.com'));
  assert.equal(isBlacklisted('https://youtube.com/'), false);

  // An empty list blocks nothing and removes the overlay.
  app.state.local[BLACKLIST_KEY] = [];
  app.chrome.storage.onChanged.fire(
    { [BLACKLIST_KEY]: { newValue: [] } },
    'local',
  );
  await app.poll();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(app.state.overlay, null);
  assert.equal(isBlacklisted('https://example.com/'), false);
  setBlacklist(DEFAULT_BLACKLIST);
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

test('whitelist matches the channel on every YouTube host', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({ author_url: 'https://www.youtube.com/@KenForrest' }),
  });
  try {
    for (const host of ['www.youtube.com', 'youtube.com', 'm.youtube.com'])
      assert.equal(
        await isWhitelisted(`https://${host}/watch?v=${host}`),
        true,
        host,
      );
    assert.equal(
      await isWhitelisted('https://youtube.com.example.com/watch?v=x'),
      false,
    );
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('whitelisted videos are never redirected and never spend time', async () => {
  const video = 'https://www.youtube.com/watch?v=whitelisted';
  const tabs = [
    { id: 1, windowId: 1, active: true, url: video },
    { id: 2, windowId: 1, active: false, url: 'https://reddit.com/' },
  ];
  const app = await harness({ tabs, whitelisted: [video] });
  const view = await app.poll();
  assert.equal(view.blocked, false);
  assert.deepEqual(
    app.state.redirects.map((item) => item.id),
    [2],
  );
  app.state.tabs = [{ id: 1, windowId: 1, active: true, url: video }];
  app.state.redirects.length = 0;
  await app.message(
    { type: 'start-site-timer', durationMs: 300000, destination: video },
    1,
    extensionOrigin + '/blocked.html',
  );
  app.state.now += 60000;
  const after = await app.poll();
  assert.equal(after.remainingMs, 300000);
  assert.equal(after.running, false);
  assert.equal(app.state.redirects.length, 0);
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
    this.attributes = {};
    const classes = new Set();
    this.classList = {
      toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)),
      contains: (name) => classes.has(name),
    };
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
  setAttribute(name, value) {
    this.attributes[name] = value;
  }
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
    createElementNS: () => new Element(),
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
  const panel = host.shadow.children[1];
  const [mark, label, display] = panel.children;
  const shortBar = mark.children[1];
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
  assert.equal(panel.classList.contains('low'), true);
  assert.equal(shortBar.attributes.fill, '#ff4a3d');
  reply = { ...reply, remainingMs: 290000, running: false };
  winEvents.blur();
  await flush();
  assert.equal(label.textContent, 'Paused');
  assert.equal(shortBar.attributes.height, '184');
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

test('allowed subreddits match on the URL alone, on every Reddit host', async () => {
  setAllowedSubreddits(['learnprogramming']);
  try {
    for (const url of [
      'https://www.reddit.com/r/learnprogramming/',
      'https://old.reddit.com/r/LearnProgramming/comments/abc/title/',
      'https://reddit.com/r/learnprogramming',
    ])
      assert.equal(await isWhitelisted(url), true, url);
    for (const url of [
      'https://www.reddit.com/',
      'https://www.reddit.com/r/learnprogrammingx/',
      'https://www.reddit.com/r/popular/',
      'https://notreddit.com/r/learnprogramming/',
    ])
      assert.equal(await isWhitelisted(url), false, url);
  } finally {
    setAllowedSubreddits([]);
  }
});
