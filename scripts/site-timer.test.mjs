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
const { SCHEDULE_KEY, readSchedule, isBlockingTime } = await load(
  'src/shared/schedule.ts',
);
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
  blacklistedSite,
} = await load('src/shared/blacklist.ts');
// pass-cap.ts imports today() from forced-wait.ts; pass the day in instead.
const passCap = await import(
  `data:text/javascript;base64,${Buffer.from(
    (
      await transformWithOxc(
        (await source('src/shared/pass-cap.ts')).replace(
          /^import[\s\S]*?;\s*/m,
          'const today = () => "2026-1-2";\n',
        ),
        'pass-cap.ts',
      )
    ).code,
  ).toString('base64')}`
);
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
const { SAVED_TABS_KEY, readSaveTabSettings, readSavedTabs, timeAgo } =
  await load('src/shared/saved-tabs.ts');
// saved-tabs.ts runs in the same context as the worker, so it sees the fake chrome and clock.
const lockIn = await load('src/shared/lock-in.ts');
const cooldown = await load('src/shared/cooldown.ts');
const audioTimer = await load('src/shared/audio-timer.ts');
const timerReset = await load('src/shared/timer-reset.ts');
const backgroundSource =
  (await source('src/shared/saved-tabs.ts')).replace(/^export /gm, '') +
  (await source('src/background.ts')).replace(/^import[\s\S]*?;\s*/gm, '');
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
    created: [],
    alarms: {},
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
      create: async (props) => {
        const tab = { id: 100 + state.created.length, active: true, ...props };
        state.created.push(tab);
        state.tabs.push(tab);
        return structuredClone(tab);
      },
      remove: async (ids) => {
        state.tabs = state.tabs.filter((tab) => !ids.includes(tab.id));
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
    alarms: {
      create(name, info) {
        state.alarms[name] = info;
      },
      async clear(name) {
        delete state.alarms[name];
      },
      onAlarm: event(),
    },
  };
  vm.runInNewContext(backgroundCode, {
    chrome,
    URL,
    Date: class extends Date {
      constructor() {
        super(state.now);
      }
      static now = () => state.now;
    },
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
    SCHEDULE_KEY,
    readSchedule,
    isBlockingTime,
    blacklistedSite,
    ...passCap,
    ...lockIn,
    ...cooldown,
    ...audioTimer,
    ...timerReset,
    today: () => '2026-1-2',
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
  const start = (durationMs = 300000, destination = 'https://youtube.com/') =>
    message(
      {
        type: 'start-site-timer',
        durationMs,
        destination,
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

test('a blocked tab playing sound keeps the timer going only when the setting is on', async () => {
  for (const keep of [false, true]) {
    const app = await harness({ local: { keepTimerForAudio: keep } });
    await app.start();
    app.state.tabs[0].url = 'https://youtube.com/watch?v=test';
    await app.poll();
    // Switch to another tab while the video keeps playing.
    app.state.tabs[0].active = false;
    app.state.tabs[0].audible = true;
    app.state.tabs.push({
      id: 2,
      windowId: 1,
      active: true,
      url: 'https://example.com/',
    });
    await app.poll(2);
    app.state.now += 10000;
    assert.equal((await app.poll(2)).remainingMs, keep ? 290000 : 300000);
    if (!keep) continue;
    // The worker wakes up when the time runs out, even with no tab polling.
    assert.equal(app.state.alarms.expire.when, app.state.now + 290000);
    // Muting the tab, or leaving the browser with it muted, pauses the timer.
    app.state.tabs[0].mutedInfo = { muted: true };
    app.state.focused = false;
    await app.poll(2);
    app.state.now += 10000;
    assert.equal((await app.poll(2)).remainingMs, 290000);
    assert.equal(app.state.alarms.expire, undefined);
  }
});

test('expiry closes and saves every blocked tab and another Continue starts a fresh allowance', async () => {
  const app = await harness();
  await app.start(2000);
  app.state.tabs[0].url = 'https://youtube.com/watch?v=test&list=abc';
  app.state.tabs[0].title = 'A video';
  app.state.tabs.push(
    { id: 2, windowId: 1, active: false, url: 'https://reddit.com/r/test/' },
    { id: 3, windowId: 2, active: true, url: 'https://example.com/' },
    // Bare homepages are closed but not saved.
    { id: 5, windowId: 1, active: false, url: 'https://www.youtube.com/' },
    { id: 6, windowId: 1, active: false, url: 'https://reddit.com/?feed=home' },
  );
  await app.poll();
  app.state.now += 2001;
  assert.equal((await app.poll()).remainingMs, 0);
  assert.equal(app.state.redirects.length, 0);
  // Window 1 only had blocked tabs, so it gets a new tab instead of closing.
  assert.deepEqual(
    app.state.tabs.map((tab) => tab.id),
    [3, 100],
  );
  assert.equal(app.state.created[0].windowId, 1);
  const [group, ...rest] = readSavedTabs(app.state.local[SAVED_TABS_KEY]);
  assert.equal(rest.length, 0);
  assert.equal(group.closedAt, app.state.now);
  assert.deepEqual(
    group.tabs.map((tab) => [tab.url, tab.title]),
    [
      ['https://youtube.com/watch?v=test&list=abc', 'A video'],
      ['https://reddit.com/r/test/', 'https://reddit.com/r/test/'],
    ],
  );
  // Opening a blocked site afterwards is redirected, not saved again.
  app.state.tabs.push({
    id: 4,
    windowId: 2,
    active: false,
    url: 'https://reddit.com/',
  });
  await app.poll(3);
  assert.equal(app.state.redirects.length, 1);
  assert.equal(readSavedTabs(app.state.local[SAVED_TABS_KEY]).length, 1);
  assert.equal((await app.start()).remainingMs, 300000);
});

test('running out with only homepages open closes them and saves nothing', async () => {
  const app = await harness();
  await app.start(2000);
  app.state.tabs[0].url = 'https://www.youtube.com/';
  app.state.tabs.push({
    id: 3,
    windowId: 2,
    active: true,
    url: 'https://example.com/',
  });
  await app.poll();
  app.state.now += 2001;
  await app.poll(3);
  assert.deepEqual(
    app.state.tabs.map((tab) => tab.id),
    [3, 100],
  );
  assert.equal(app.state.local[SAVED_TABS_KEY], undefined);
});

async function runOut(local) {
  const app = await harness({ local });
  await app.start(2000);
  app.state.tabs[0].url = 'https://www.youtube.com/watch?v=x';
  app.state.tabs.push(
    { id: 2, windowId: 1, active: false, url: 'https://www.reddit.com/' },
    { id: 3, windowId: 2, active: true, url: 'https://example.com/' },
  );
  await app.poll();
  app.state.now += 2001;
  await app.poll(3);
  return app;
}

test('with saving turned off, blocked tabs still close but nothing is saved', async () => {
  const app = await runOut({ saveTabs: false, saveHomepages: true });
  assert.deepEqual(
    app.state.tabs.map((tab) => tab.id),
    [3, 100],
  );
  assert.equal(app.state.local[SAVED_TABS_KEY], undefined);
});

test('with homepages turned on, bare homepages are saved too', async () => {
  const app = await runOut({ saveHomepages: true });
  const [group] = readSavedTabs(app.state.local[SAVED_TABS_KEY]);
  assert.deepEqual(
    group.tabs.map((tab) => tab.url),
    ['https://www.youtube.com/watch?v=x', 'https://www.reddit.com/'],
  );
});

test('saving defaults to on, homepages to off', () => {
  assert.deepEqual(readSaveTabSettings({}), {
    saveTabs: true,
    saveHomepages: false,
  });
});

test('clearing the timer redirects blocked tabs without saving them', async () => {
  const app = await harness();
  await app.start();
  app.state.tabs[0].url = 'https://youtube.com/';
  await app.poll();
  await app.message({ type: 'reset-site-timer' });
  assert.equal(app.state.redirects.length, 1);
  assert.equal(app.state.local[SAVED_TABS_KEY], undefined);
});

test('outside the schedule blocked sites open and the timer does not run', async () => {
  const app = await harness({
    local: { [SCHEDULE_KEY]: { days: [] } },
  });
  await app.start();
  app.state.tabs[0].url = 'https://youtube.com/';
  await app.poll();
  app.state.now += 30000;
  await app.poll();
  assert.equal(app.state.redirects.length, 0);
  assert.equal(app.state.local.siteTimer.remainingMs, 300000);
  await app.message({ type: 'reset-site-timer' });
  assert.equal(app.state.redirects.length, 0);
});

test('saved tab groups are validated and time ago reads naturally', () => {
  assert.deepEqual(readSavedTabs('junk'), []);
  assert.deepEqual(
    readSavedTabs([
      { id: 'a', closedAt: 1, tabs: [{ url: 'https://x.com/', title: '' }] },
      { id: 'b', closedAt: 2, tabs: [] },
      { id: 3 },
    ]),
    [
      {
        id: 'a',
        closedAt: 1,
        tabs: [{ url: 'https://x.com/', title: 'https://x.com/' }],
      },
    ],
  );
  const now = 10 * 86400000;
  assert.equal(timeAgo(now - 5000, now), 'just now');
  assert.equal(timeAgo(now - 5 * 60000, now), '5 min ago');
  assert.equal(timeAgo(now - 3 * 3600000, now), '3 h ago');
  assert.equal(timeAgo(now - 86400000, now), 'yesterday');
  assert.equal(timeAgo(now - 4 * 86400000, now), '4 days ago');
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

test('unused time is cleared after the chosen hours, also with the browser closed', async () => {
  const hour = 3600000;
  assert.equal(timerReset.readTimerResetHours(undefined), 0);
  assert.equal(timerReset.readTimerResetHours(2), 0);
  const app = await harness({ local: { timerResetHours: 1 } });
  await app.start(3 * hour);
  // Time spent on a blocked site is not time away.
  app.state.tabs[0].url = 'https://youtube.com/';
  await app.poll();
  app.state.now += 2 * hour;
  assert.equal((await app.poll()).remainingMs, hour);
  const leftAt = app.state.now;
  app.state.focused = false;
  await app.poll();
  app.state.now = leftAt + hour - 1;
  assert.equal((await app.poll()).remainingMs, hour);

  const reopen = (local) =>
    harness({
      local: { ...structuredClone(app.state.local), ...local },
      now: leftAt + 24 * hour,
      tabs: [{ id: 1, windowId: 1, active: true, url: 'https://youtube.com/' }],
    });
  const kept = await reopen({ timerResetHours: 0 });
  assert.equal((await kept.poll()).remainingMs, hour);
  const cleared = await reopen({});
  assert.equal((await cleared.poll()).remainingMs, 0);
  assert.equal(cleared.state.redirects.length, 1);
  // A cooldown counts from when the time was cleared, not from reopening.
  assert.deepEqual(cleared.state.local.cooldownVisits, {
    running: false,
    ended: leftAt + hour,
  });

  // Still open: the minute alarm clears it without a visit to a blocked site.
  app.state.now = leftAt + hour;
  app.chrome.alarms.onAlarm.fire({ name: 'schedule' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(app.state.local.siteTimer.remainingMs, 0);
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
  getAttribute(name) {
    return this.attributes[name] ?? null;
  }
  removeAttribute(name) {
    delete this.attributes[name];
  }
  addEventListener(name, handler) {
    this.events[name] = handler;
  }
  after(child) {
    this.afterElement = child;
  }
}

// Turns the bundle's chunk imports into reads from a `chunks` object passed to the VM.
async function inlineChunks(code) {
  const chunks = {};
  const imports = [
    ...code.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']\.\/([^"']+)["'];?/g),
  ];
  for (const [, , file] of imports)
    chunks[file] = await import(
      new URL('../dist/assets/' + file, import.meta.url)
    );
  return {
    chunks,
    code: code
      .replace(
        /import\s*\{([^}]*)\}\s*from\s*["']\.\/([^"']+)["'];?/g,
        (_, names, file) =>
          `const {${names.replace(/\s+as\s+/g, ':')}} = chunks[${JSON.stringify(file)}];`,
      )
      .replace(/import\s*["'][^"']+["'];?/g, ''),
  };
}

test('Continue grants a duration without writing storage and handles failure', async () => {
  const { code, chunks } = await inlineChunks(
    await source('dist/assets/blocked.js'),
  );
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  for (const [ok, stored, durationMs] of [
    [true, {}, 300000],
    [false, {}, 300000],
    [true, { timerMinutes: 12 }, 720000],
    [true, { timerMinutes: 9999 }, 7200000],
  ]) {
    const button = new Element();
    const location = {
      search: '?destination=' + encodeURIComponent('https://youtube.com/'),
      href: 'blocked.html',
    };
    const values = {};
    vm.runInNewContext(code, {
      chunks,
      console,
      URLSearchParams,
      setInterval,
      clearInterval,
      window: { location },
      document: {
        querySelector: () => button,
        createElement: () => new Element(),
      },
      chrome: {
        runtime: {
          sendMessage: async (message) => {
            assert.equal(location.href, 'blocked.html');
            assert.equal(message.durationMs, durationMs);
            return { ok };
          },
        },
        storage: {
          local: {
            get: async () => stored,
            set: async (update) => Object.assign(values, update),
          },
        },
      },
    });
    await flush();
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

test('blocking follows the saved days and hours', () => {
  // 2026-12-14 is a Monday.
  const at = (day, time) => new Date(`2026-12-${14 + day}T${time}:00`);
  const always = readSchedule(undefined);
  assert.equal(isBlockingTime(always, at(6, '03:00')), true);

  const work = readSchedule({
    days: [1, 2, 3, 4, 5, 9, 'x'],
    ranges: [
      { start: '09:00', end: '17:00' },
      { start: '19:00', end: '20:00' },
      { start: '10:00', end: '10:00' },
      { start: '25:00', end: '26:00' },
    ],
  });
  assert.deepEqual(work.days, [1, 2, 3, 4, 5]);
  assert.equal(work.ranges.length, 2);
  assert.equal(isBlockingTime(work, at(0, '08:59')), false);
  assert.equal(isBlockingTime(work, at(0, '09:00')), true);
  assert.equal(isBlockingTime(work, at(0, '16:59')), true);
  assert.equal(isBlockingTime(work, at(0, '17:00')), false);
  assert.equal(isBlockingTime(work, at(0, '19:30')), true);
  assert.equal(isBlockingTime(work, at(5, '10:00')), false); // Saturday

  const night = readSchedule({
    days: [1],
    ranges: [{ start: '22:00', end: '02:00' }],
  });
  assert.equal(isBlockingTime(night, at(0, '23:00')), true);
  assert.equal(isBlockingTime(night, at(0, '01:00')), true);
  assert.equal(isBlockingTime(night, at(0, '12:00')), false);

  assert.equal(
    isBlockingTime(readSchedule({ days: [] }), at(0, '12:00')),
    false,
  );
});

test('the late-night reminder shows only during its hours', async () => {
  const { readLateNight, isLateNight } = await load('src/shared/late-night.ts');
  const at = (time) => new Date(`2026-12-14T${time}:00`);
  const night = readLateNight(undefined);
  assert.deepEqual(night, { on: true, start: '23:00', end: '05:00' });
  assert.equal(isLateNight(night, at('22:59')), false);
  assert.equal(isLateNight(night, at('23:00')), true);
  assert.equal(isLateNight(night, at('02:30')), true);
  assert.equal(isLateNight(night, at('05:00')), false);
  assert.equal(isLateNight(night, at('14:00')), false);

  assert.equal(isLateNight({ ...night, on: false }, at('02:30')), false);
  const evening = readLateNight({ on: true, start: '20:00', end: '22:00' });
  assert.equal(isLateNight(evening, at('21:00')), true);
  assert.equal(isLateNight(evening, at('23:00')), false);
  // Bad or equal hours fall back to the defaults; the switch is kept.
  assert.deepEqual(readLateNight({ on: false, start: '10:00', end: '10:00' }), {
    on: false,
    start: '23:00',
    end: '05:00',
  });
  assert.deepEqual(readLateNight({ start: '25:00', end: 'x' }), night);
});

test('forced wait grows per use and resets each day', async () => {
  const { readForcedWait, readUsesToday, waitSeconds } = await load(
    'src/shared/forced-wait.ts',
  );
  const off = readForcedWait(undefined);
  assert.deepEqual(off, { on: false, start: 10, grow: '+10' });
  assert.deepEqual(readForcedWait({ on: true, start: 7, grow: 'x3' }), {
    on: true,
    start: 10,
    grow: '+10',
  });
  const ladder = (grow) =>
    [0, 1, 2, 3].map((uses) => waitSeconds({ on: true, start: 5, grow }, uses));
  assert.deepEqual(ladder('0'), [5, 5, 5, 5]);
  assert.deepEqual(ladder('+30'), [5, 35, 65, 95]);
  assert.deepEqual(ladder('x2'), [5, 10, 20, 40]);
  assert.equal(readUsesToday({ day: '2026-1-2', count: 3 }, '2026-1-2'), 3);
  assert.equal(readUsesToday({ day: '2026-1-1', count: 3 }, '2026-1-2'), 0);
  assert.equal(readUsesToday(undefined, '2026-1-2'), 0);
});

test('typed commitment unlocks on the sentence or a long enough reason', async () => {
  const { DEFAULT_SENTENCE, commitmentMet, readTypedCommitment } = await load(
    'src/shared/typed-commitment.ts',
  );
  const off = readTypedCommitment(undefined);
  assert.deepEqual(off, {
    on: false,
    mode: 'sentence',
    sentence: DEFAULT_SENTENCE,
    minLength: 40,
  });
  assert.equal(commitmentMet(off, ''), true);
  assert.equal(
    readTypedCommitment({ sentence: '   ' }).sentence,
    DEFAULT_SENTENCE,
  );
  assert.equal(readTypedCommitment({ minLength: 999 }).minLength, 200);
  assert.equal(readTypedCommitment({ minLength: 3 }).minLength, 10);

  const sentence = readTypedCommitment({
    on: true,
    sentence: 'I  choose this.',
  });
  assert.equal(commitmentMet(sentence, 'I choose this'), false);
  assert.equal(commitmentMet(sentence, ' I choose\nthis. '), true);
  assert.equal(commitmentMet(sentence, 'i choose this.'), false);

  const reason = readTypedCommitment({
    on: true,
    mode: 'reason',
    minLength: 10,
  });
  assert.equal(commitmentMet(reason, 'too   short'), false);
  assert.equal(commitmentMet(reason, 'long enough!'), true);
});

test('daily pass cap is one count for all sites and resets each day', async () => {
  const { readPassCap, readPassUses, passesLeft } = passCap;
  assert.deepEqual(readPassCap(undefined), { on: false, count: 3 });
  assert.deepEqual(readPassCap({ on: true, count: 11 }), {
    on: true,
    count: 3,
  });
  assert.equal(readPassUses({ day: '2026-1-2', count: 2 }), 2);
  assert.equal(readPassUses({ day: '2026-1-1', count: 2 }), 0);
  assert.equal(readPassUses(undefined), 0);
  // Per-site counts saved by older versions add up to today's total.
  assert.equal(
    readPassUses({ day: '2026-1-2', sites: { 'reddit.com': 1, 'x.com': 1 } }),
    2,
  );
  const cap = { on: true, count: 2 };
  assert.equal(passesLeft(cap, 2), 0);
  assert.equal(passesLeft(cap, 1), 1);
  assert.equal(passesLeft({ on: false, count: 2 }, 5), null);
});

test("the worker refuses Continue on any site once today's passes are used", async () => {
  const app = await harness({
    local: { passCap: { on: true, count: 2 } },
  });
  assert.equal((await app.start()).ok, true);
  assert.deepEqual(app.state.local.passCapUses, { day: '2026-1-2', count: 1 });
  await app.message({ type: 'reset-site-timer' });
  // A different site spends from the same daily count.
  assert.equal((await app.start(300000, 'https://reddit.com/')).ok, true);
  assert.deepEqual(app.state.local.passCapUses, { day: '2026-1-2', count: 2 });
  await app.message({ type: 'reset-site-timer' });
  // Neither site has passes left now, including one not used today.
  assert.equal((await app.start(300000, 'https://reddit.com/')).ok, false);
  const refused = await app.start();
  assert.equal(refused.ok, false);
  assert.match(refused.error, /No passes left today/);
});

test('a lock-in session cannot be cleared or replaced until it runs out', async () => {
  const { lockInChoices, readLockIn } = lockIn;
  assert.deepEqual(readLockIn(undefined), { on: false, lengths: [1, 2, 5] });
  assert.deepEqual(
    readLockIn({ on: true, lengths: [30, 7, 1] }).lengths,
    [1, 30],
  );
  assert.deepEqual(
    lockInChoices({ on: true, lengths: [1, 10, 30] }, 15),
    [1, 10],
  );
  assert.deepEqual(lockInChoices({ on: true, lengths: [10] }, 5), [5]);

  const app = await harness({ local: { lockIn: { on: true, lengths: [1] } } });
  assert.equal((await app.start(60000)).ok, true);
  assert.equal((await app.poll()).locked, true);
  assert.equal(app.state.local.siteTimer.locked, true); // survives a browser restart
  const cleared = await app.message({ type: 'reset-site-timer' });
  assert.equal(cleared.ok, false);
  assert.match(cleared.error, /Locked in/);
  assert.equal((await app.start(1000)).ok, false); // no swapping for a shorter one
  app.state.tabs[0].url = 'https://youtube.com/';
  await app.poll();
  app.state.now += 60000;
  assert.equal((await app.poll()).locked, false);
  assert.equal((await app.message({ type: 'reset-site-timer' })).ok, true);
});

test('settings lock applies while a visit runs, or always', async () => {
  const { readSettingsLock, isLocked } = await load(
    'src/shared/settings-lock.ts',
  );
  assert.deepEqual(readSettingsLock(undefined), {
    on: false,
    when: 'blocking',
    waitMinutes: 1,
  });
  assert.deepEqual(readSettingsLock({ on: true, when: 'x', waitMinutes: 99 }), {
    on: true,
    when: 'blocking',
    waitMinutes: 1,
  });
  const blocking = { on: true, when: 'blocking', waitMinutes: 1 };
  assert.equal(isLocked(blocking, true), true);
  assert.equal(isLocked(blocking, false), false);
  assert.equal(isLocked({ ...blocking, when: 'forever' }, false), true);
  assert.equal(isLocked({ ...blocking, on: false }, true), false);
});

test('cooldown blocks every site until its time after the visit ended', async () => {
  const { readCooldown, readCooldownVisits, cooldownEndsAt } = await load(
    'src/shared/cooldown.ts',
  );
  assert.deepEqual(readCooldown(undefined), { on: false, minutes: 30 });
  assert.deepEqual(readCooldown({ on: true, minutes: 1 }), {
    on: true,
    minutes: 30,
  });
  assert.deepEqual(readCooldownVisits({ running: 'yes', ended: 'x' }), {
    running: false,
    ended: null,
  });
  const visits = readCooldownVisits({ running: false, ended: 0 });
  const on = { on: true, minutes: 30 };
  assert.equal(cooldownEndsAt(on, visits, 60000), 1800000);
  assert.equal(cooldownEndsAt(on, visits, 1800000), null);
  assert.equal(cooldownEndsAt({ on: false, minutes: 30 }, visits, 60000), null);
  assert.equal(cooldownEndsAt(on, readCooldownVisits(undefined), 60000), null);
});

test('the worker refuses Continue for every blocked site while cooling down', async () => {
  const app = await harness({ local: { cooldown: { on: true, minutes: 30 } } });
  assert.equal((await app.start(2000)).ok, true);
  app.state.tabs[0].url = 'https://youtube.com/watch?v=test';
  await app.poll();
  // Still on the visit: the cooldown hasn't started.
  assert.deepEqual(app.state.local.cooldownVisits, {
    running: true,
    ended: null,
  });
  app.state.now += 2001;
  assert.equal((await app.poll()).remainingMs, 0);
  const endedAt = app.state.now;
  assert.deepEqual(app.state.local.cooldownVisits, {
    running: false,
    ended: endedAt,
  });
  app.state.tabs.push({
    id: 7,
    windowId: 1,
    active: true,
    url: extensionOrigin + '/blocked.html?destination=https://reddit.com/',
  });
  const start = () =>
    app.message(
      {
        type: 'start-site-timer',
        durationMs: 1000,
        destination: 'https://reddit.com/',
      },
      7,
    );
  // The YouTube visit cooled down Reddit too.
  const refused = await start();
  assert.equal(refused.ok, false);
  assert.match(refused.error, /cooling down/);
  app.state.now = endedAt + 30 * 60000;
  assert.equal((await start()).ok, true);
});

test('Reels pages go to the Instagram home page only while the switch is on', async () => {
  const { code } = await transformWithOxc(
    await source('src/instagram-cleanup.ts'),
    'instagram-cleanup.ts',
  );
  const visit = async (igHideReels, pathname) => {
    let sentTo = null;
    const navigation = event();
    const location = { pathname: '/', replace: (url) => (sentTo = url) };
    vm.runInNewContext(code, {
      document: {
        createElement: () => ({}),
        documentElement: { append() {}, toggleAttribute() {} },
      },
      location,
      navigation: {
        addEventListener: (_type, fn) => navigation.addListener(fn),
      },
      chrome: {
        storage: {
          local: { get: async () => ({ igHideReels }) },
          onChanged: event(),
        },
      },
      console,
    });
    await new Promise((resolve) => setImmediate(resolve));
    // Clicking a link on Instagram changes the URL without a page load.
    location.pathname = pathname;
    navigation.fire();
    return sentTo;
  };
  for (const path of [
    '/reels/DejT62APa5A/',
    '/reels/',
    '/reel/DejT62APa5A/',
    '/some.name/reel/DejT62APa5A/',
    '/some.name/reels/',
  ]) {
    assert.equal(await visit(true, path), '/', path);
    assert.equal(await visit(undefined, path), null, path);
  }
  for (const path of ['/', '/p/DejT62APa5A/', '/reelsfan/', '/direct/inbox/'])
    assert.equal(await visit(true, path), null, path);
});
