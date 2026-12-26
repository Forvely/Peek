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
const pagePass = await load('src/shared/page-pass.ts');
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
      onReplaced: event(),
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
    ...pagePass,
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

test('with the YouTube setting on, a YouTube tab uses time only while it plays sound', async () => {
  for (const [on, url, silentMs] of [
    [false, 'https://www.youtube.com/watch?v=test', 290000],
    [true, 'https://www.youtube.com/watch?v=test', 300000],
    // Other blocked sites count down as usual.
    [true, 'https://www.reddit.com/', 290000],
  ]) {
    const app = await harness({ local: { ytTimerOnlyWithAudio: on } });
    await app.start();
    app.state.tabs[0].url = url;
    await app.poll();
    app.state.now += 10000;
    const silent = await app.poll();
    assert.equal(silent.remainingMs, silentMs);
    assert.equal(silent.running, silentMs === 290000);
    // Playing runs the timer in every case.
    app.state.tabs[0].audible = true;
    assert.equal((await app.poll()).running, true);
    app.state.now += 10000;
    assert.equal((await app.poll()).remainingMs, silentMs - 10000);
  }
});

test('changing the YouTube timer setting applies without a restart', async () => {
  const app = await harness();
  await app.start();
  app.state.tabs[0].url = 'https://www.youtube.com/watch?v=test';
  assert.equal((await app.poll()).running, true);
  await app.chrome.storage.local.set({ ytTimerOnlyWithAudio: true });
  app.chrome.storage.onChanged.fire(
    { ytTimerOnlyWithAudio: { newValue: true } },
    'local',
  );
  assert.equal((await app.poll()).running, false);
  // With no visit time left, a silent YouTube tab is still blocked.
  await app.message({ type: 'reset-site-timer' });
  app.state.tabs = [
    { id: 1, windowId: 1, active: true, url: 'https://www.youtube.com/' },
  ];
  await app.poll();
  assert.match(app.state.tabs[0].url, /blocked\.html/);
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

test('one Continue opens every tab waiting on the block page', async () => {
  const video = 'https://www.youtube.com/watch?v=a&t=5';
  const blocked = (id, destination) => ({
    id,
    windowId: 1,
    active: id === 1,
    url: `${extensionOrigin}/blocked.html?destination=${encodeURIComponent(destination)}`,
  });
  const app = await harness({
    local: { lockIn: { on: true } },
    tabs: [
      blocked(1, 'https://youtube.com/'),
      blocked(2, video),
      blocked(3, 'https://reddit.com/r/test/'),
      blocked(4, 'javascript:alert(1)'),
      { id: 5, windowId: 1, active: false, url: 'https://example.com/' },
    ],
  });
  // Nothing opens until a visit has started.
  await app.poll();
  assert.equal(app.state.redirects.length, 0);
  assert.equal((await app.start()).ok, true);
  // The tab that asked opens its own site, after counting the wait.
  assert.deepEqual(app.state.redirects, [
    { id: 2, url: video },
    { id: 3, url: 'https://reddit.com/r/test/' },
  ]);
  assert.equal(app.state.local.passCapUses.count, 1);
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

test('clearing the timer closes and saves blocked tabs like running out does', async () => {
  const app = await harness();
  await app.start();
  app.state.tabs[0].url = 'https://youtube.com/watch?v=x';
  app.state.tabs.push({
    id: 3,
    windowId: 2,
    active: true,
    url: 'https://example.com/',
  });
  await app.poll();
  await app.message({ type: 'reset-site-timer' });
  assert.equal(app.state.redirects.length, 0);
  assert.deepEqual(
    app.state.tabs.map((tab) => tab.id),
    [3, 100],
  );
  const groups = readSavedTabs(app.state.local[SAVED_TABS_KEY]);
  assert.deepEqual(
    groups.map((group) => group.tabs.map((tab) => tab.url)),
    [['https://youtube.com/watch?v=x']],
  );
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

test('a lock-in session can be cleared but not replaced until it runs out', async () => {
  const { lockInChoices, readLockIn } = lockIn;
  assert.deepEqual(readLockIn(undefined), { on: false, lengths: [1, 2, 5] });
  assert.deepEqual(
    readLockIn({ on: true, lengths: [30, 7, 1] }).lengths,
    [1, 30],
  );
  assert.deepEqual(
    lockInChoices({ on: true, lengths: [1, 10, 30] }, 15),
    [1, 10, 15],
  );
  assert.deepEqual(lockInChoices({ on: true, lengths: [10] }, 5), [5]);
  // The normal time is always offered, also above the longest length.
  assert.deepEqual(
    lockInChoices({ on: true, lengths: [1, 30] }, 60),
    [1, 30, 60],
  );
  assert.deepEqual(lockInChoices({ on: true, lengths: [1, 5] }, 5), [1, 5]);

  const app = await harness({ local: { lockIn: { on: true, lengths: [1] } } });
  assert.equal((await app.start(60000)).ok, true);
  assert.equal(app.state.local.siteTimer.locked, true); // survives a browser restart
  assert.equal((await app.start(1000)).ok, false); // no swapping for a shorter one
  app.state.tabs[0].url = 'https://youtube.com/';
  await app.poll();
  app.state.now += 60000;
  assert.equal((await app.poll()).remainingMs, 0);

  // Clear timer ends it early, and the next visit can start.
  const early = await harness({
    local: { lockIn: { on: true, lengths: [1] } },
  });
  await early.start(60000);
  const cleared = await early.message({ type: 'reset-site-timer' });
  assert.equal(cleared.ok, true);
  assert.equal(cleared.remainingMs, 0);
  assert.equal(early.state.local.siteTimer.locked, undefined);
  assert.equal((await early.start(30000)).remainingMs, 30000);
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

test('the filtered home feed marks only cards from allowed channels', async () => {
  const { code } = await transformWithOxc(
    await source('src/youtube-cleanup.ts'),
    'youtube-cleanup.ts',
  );
  // A card has channel links, or only a video link that needs a lookup.
  const card = (channelLinks, videoLink = '/watch?v=unused') => {
    const link = (href) => ({ getAttribute: () => href });
    return {
      allowed: null,
      querySelectorAll: () => channelLinks.map(link),
      querySelector: () => link(videoLink),
      toggleAttribute(_name, on) {
        this.allowed = on;
      },
    };
  };
  const run = async (channels) => {
    const cards = {
      allowed: card(['/@Allowed.One']),
      other: card(['/@other']),
      similar: card(['/@allowed.one2']),
      encoded: card(['/@%C3%A9milie']),
      lookedUp: card([], '/watch?v=good1234567&pp=x'),
      lookedUpOther: card([], '/watch?v=bad12345678'),
      failed: card([], '/watch?v=gone1234567'),
      short: card([], '/shorts/good1234567'),
    };
    const lookups = [];
    vm.runInNewContext(code, {
      document: {
        createElement: () => ({}),
        documentElement: {
          append() {},
          toggleAttribute() {},
          matches: () => true,
        },
        querySelectorAll: () => Object.values(cards),
        addEventListener() {},
      },
      location: { pathname: '/' },
      MutationObserver: class {
        observe() {}
        disconnect() {}
      },
      URL,
      fetch: async (url) => {
        lookups.push(url);
        if (url.includes('gone')) return { ok: false };
        const name = url.includes('good') ? 'Allowed.One' : 'other';
        return {
          ok: true,
          json: async () => ({
            author_url: `https://www.youtube.com/@${name}`,
          }),
        };
      },
      chrome: {
        storage: {
          local: { get: async () => ({ channels }) },
          onChanged: event(),
        },
      },
      console,
    });
    await new Promise((resolve) => setImmediate(resolve));
    const shown = Object.keys(cards).filter((name) => cards[name].allowed);
    return { shown, lookups: lookups.length };
  };
  assert.deepEqual(
    await run([{ handle: 'allowed.one' }, { handle: 'émilie' }]),
    { shown: ['allowed', 'encoded', 'lookedUp'], lookups: 3 },
  );
  // With no allowed channels nothing shows, and nothing needs looking up.
  assert.deepEqual(await run([]), { shown: [], lookups: 0 });
});

test('a page pass matches single videos and posts only', async () => {
  const { singlePage } = pagePass;
  for (const url of [
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://m.youtube.com/watch?list=PL1&v=dQw4w9WgXcQ&t=42s',
    'https://youtube.com./shorts/dQw4w9WgXcQ?feature=share',
    'https://youtu.be/dQw4w9WgXcQ?t=5',
  ])
    assert.deepEqual(
      singlePage(url),
      { key: 'video:dQw4w9WgXcQ', noun: 'video' },
      url,
    );
  for (const url of [
    'https://www.reddit.com/r/test/comments/1abc2d/',
    'https://old.reddit.com/r/test/comments/1abc2d',
    'https://www.reddit.com/r/test/comments/1ABC2D/some_title/xyz789/?context=3',
    'https://www.reddit.com/r/test/comments/1abc2d/comment/xyz789/',
  ])
    assert.deepEqual(
      singlePage(url),
      { key: 'post:1abc2d', noun: 'post' },
      url,
    );
  for (const url of [
    undefined,
    'not a url',
    'javascript:alert(1)',
    'https://www.youtube.com/',
    'https://www.youtube.com/watch',
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/@kenforrest',
    'https://www.youtube.com/results?search_query=dQw4w9WgXcQ',
    'https://www.youtube.com/shorts/',
    'https://www.youtube.com/playlist?list=PL1&v=dQw4w9WgXcQ',
    'https://youtu.be/',
    'https://www.reddit.com/',
    'https://www.reddit.com/r/test/',
    'https://www.reddit.com/r/test/comments/',
    'https://www.reddit.com/r/test/s/AbCdEf123',
    'https://www.reddit.com/search/?q=/r/test/comments/1abc2d/',
    'https://notreddit.com/r/test/comments/1abc2d/',
    'https://youtube.com.example.com/watch?v=dQw4w9WgXcQ',
  ])
    assert.equal(singlePage(url), null, String(url));
});

const passVideo = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const otherVideo = 'https://www.youtube.com/watch?v=aaaaaaaaaaa';
const passPost = 'https://www.reddit.com/r/test/comments/1abc2d/title/';

const askPass = (
  app,
  destination = passVideo,
  { reason = 'Need this for work', tabId = 1, from } = {},
) =>
  app.message(
    { type: 'open-page-pass', destination, reason },
    tabId,
    from ??
      `${extensionOrigin}/blocked.html?destination=${encodeURIComponent(destination)}`,
  );

// Moves a tab the way both page loads and in-page URL changes are reported.
async function go(app, url, tabId = 1) {
  app.state.tabs.find((tab) => tab.id === tabId).url = url;
  app.chrome.tabs.onUpdated.fire(tabId, { url });
  await app.poll(tabId);
}
const isOnBlockPage = (app, tabId = 1) =>
  app.state.tabs
    .find((tab) => tab.id === tabId)
    .url.startsWith(extensionOrigin + '/blocked.html');

test('a page pass opens during a cooldown with no passes left, and stores no reason', async () => {
  const local = {
    cooldown: { on: true, minutes: 30 },
    cooldownVisits: { running: false, ended: 1000 },
    passCap: { on: true, count: 1 },
    passCapUses: { day: '2026-1-2', count: 1 },
    forcedWait: { on: true },
    typedCommitment: { on: true },
  };
  const before = structuredClone(local);
  for (const destination of [passVideo, passPost]) {
    const app = await harness({ local });
    assert.equal((await app.start()).ok, false);
    assert.equal((await askPass(app, destination)).ok, true);
    await go(app, destination);
    assert.equal(isOnBlockPage(app), false);
    const { siteTimer, ...rest } = app.state.local;
    assert.equal(siteTimer.remainingMs, 0);
    assert.deepEqual(rest, before);
    assert.doesNotMatch(
      JSON.stringify([app.state.local, app.state.session]),
      /Need this/,
    );
  }
});

test('a page pass survives refreshes and in-page changes to the same page', async () => {
  for (const [page, ...same] of [
    [
      passVideo,
      passVideo,
      passVideo + '&t=90s',
      'https://www.youtube.com/shorts/dQw4w9WgXcQ',
    ],
    [
      passPost,
      passPost,
      'https://www.reddit.com/r/test/comments/1abc2d/comment/xyz789/',
    ],
  ]) {
    const app = await harness();
    await askPass(app, page);
    for (const url of [page, ...same]) {
      await go(app, url);
      assert.equal(isOnBlockPage(app), false, url);
    }
  }
});

test('going anywhere else from a passed page is blocked and ends the pass', async () => {
  for (const [page, elsewhere] of [
    [passVideo, otherVideo],
    [passVideo, 'https://www.youtube.com/'],
    [passVideo, 'https://www.youtube.com/results?search_query=x'],
    [passVideo, passPost],
    [passPost, 'https://www.reddit.com/r/test/'],
    [passPost, 'https://www.reddit.com/r/test/comments/9zzz9z/other/'],
  ]) {
    const app = await harness();
    await askPass(app, page);
    await go(app, page);
    await go(app, elsewhere);
    assert.equal(isOnBlockPage(app), true, elsewhere);
    await go(app, page);
    assert.equal(isOnBlockPage(app), true, 'pass should have ended');
  }
  // Unblocked sites end it too.
  const app = await harness();
  await askPass(app);
  await go(app, passVideo);
  await go(app, 'https://example.com/');
  await go(app, passVideo);
  assert.equal(isOnBlockPage(app), true);
});

test('leaving a passed page and coming straight back still ends the pass', async () => {
  const app = await harness();
  await askPass(app);
  await go(app, passVideo);
  // Both changes land before the worker gets to look at the tab.
  app.chrome.tabs.onUpdated.fire(1, { url: otherVideo });
  app.chrome.tabs.onUpdated.fire(1, { url: passVideo });
  await app.poll();
  assert.equal(isOnBlockPage(app), true);
});

test('a page pass belongs to one tab and is gone after a browser restart', async () => {
  const app = await harness();
  await askPass(app);
  await go(app, passVideo);
  app.state.tabs.push({
    id: 2,
    windowId: 1,
    active: false,
    url: 'about:blank',
  });
  await go(app, passVideo, 2);
  assert.equal(isOnBlockPage(app, 2), true);
  assert.equal(isOnBlockPage(app, 1), false);

  const tabs = () => [{ id: 1, windowId: 1, active: true, url: passVideo }];
  // The worker restarting keeps session storage; the browser restarting doesn't.
  const resumed = await harness({
    local: app.state.local,
    session: app.state.session,
    tabs: tabs(),
  });
  await resumed.poll();
  assert.equal(isOnBlockPage(resumed), false);
  const restarted = await harness({ local: app.state.local, tabs: tabs() });
  await restarted.poll();
  assert.equal(isOnBlockPage(restarted), true);

  // Chrome gives a tab a new id when it unloads it to save memory.
  app.state.tabs[0].id = 7;
  app.chrome.tabs.onReplaced.fire(7, 1);
  await app.poll(7);
  assert.equal(isOnBlockPage(app, 7), false);

  // Closing the tab forgets the pass.
  app.state.tabs.shift();
  app.chrome.tabs.onRemoved.fire(7, {});
  await app.poll(2);
  assert.deepEqual(app.state.session.pagePasses, {});
});

test('a passed page uses no visit time and stays open when a visit runs out', async () => {
  const app = await harness();
  await askPass(app);
  await go(app, passVideo);
  assert.equal((await app.poll()).blocked, false);
  app.state.tabs.push({
    id: 2,
    windowId: 1,
    active: false,
    url: 'https://www.reddit.com/r/test/',
  });
  await app.start(2000);
  app.state.tabs[0].audible = true;
  app.state.now += 10000;
  const view = await app.poll();
  assert.equal(view.remainingMs, 2000);
  assert.equal(view.running, false);
  assert.equal(view.blocked, false);
  // Spend the visit on the other tab.
  app.state.tabs[0].active = false;
  app.state.tabs[1].active = true;
  await app.poll(2);
  app.state.now += 2000;
  await app.poll(2);
  assert.deepEqual(
    app.state.tabs.map((tab) => tab.url),
    [passVideo],
  );
  assert.deepEqual(
    readSavedTabs(app.state.local[SAVED_TABS_KEY]).map((group) =>
      group.tabs.map((tab) => tab.url),
    ),
    [['https://www.reddit.com/r/test/']],
  );
});

test('the worker refuses page passes without a reason, a single page or the block page', async () => {
  for (const [destination, options] of [
    [passVideo, { reason: 'too short' }],
    [passVideo, { reason: ' '.repeat(20) }],
    [passVideo, { reason: 'a' + ' '.repeat(20) + 'b' }],
    [passVideo, { reason: undefined, from: passVideo }],
    [passVideo, { reason: 12345678901 }],
    [passVideo, { from: passVideo }],
    [passVideo, { from: extensionOrigin + '/popup.html' }],
    ['https://www.youtube.com/', {}],
    ['https://www.reddit.com/r/test/s/AbCdEf123', {}],
    ['https://example.com/watch?v=dQw4w9WgXcQ', {}],
    [undefined, { from: extensionOrigin + '/blocked.html' }],
  ]) {
    const app = await harness();
    const label = `${destination} ${JSON.stringify(options)}`;
    const reply = await (destination === undefined
      ? app.message(
          { type: 'open-page-pass', reason: 'Need this for work' },
          1,
          options.from,
        )
      : askPass(app, destination, options));
    assert.equal(reply.ok, false, label);
    await go(app, passVideo);
    assert.equal(isOnBlockPage(app), true, label);
  }
});

const { today: localDay } = await load('src/shared/forced-wait.ts');

test('one-page passes are on until turned off per site, and the worker enforces it', async () => {
  const setTo = async (app, key, on) => {
    app.state.local[key] = on;
    app.chrome.storage.onChanged.fire({ [key]: { newValue: on } }, 'local');
    await app.poll();
  };
  for (const [page, key, otherPage, otherKey] of [
    [passVideo, 'ytPagePass', passPost, 'redditPagePass'],
    [passPost, 'redditPagePass', passVideo, 'ytPagePass'],
  ]) {
    const app = await harness({ local: { [key]: false } });
    app.state.tabs.push({
      id: 2,
      windowId: 1,
      active: false,
      url: 'about:blank',
    });
    const refused = await askPass(app, page);
    assert.equal(refused.ok, false);
    assert.match(refused.error, /turned off/);
    await go(app, page);
    assert.equal(isOnBlockPage(app), true);
    // The other site has its own switch.
    assert.equal((await askPass(app, otherPage, { tabId: 2 })).ok, true);
    await go(app, otherPage, 2);
    assert.equal(isOnBlockPage(app, 2), false);

    await setTo(app, key, true);
    assert.equal((await askPass(app, page)).ok, true);
    await go(app, page);
    assert.equal(isOnBlockPage(app), false);

    // Turning it off blocks that site's open pages for good, and only those.
    await setTo(app, key, false);
    assert.equal(isOnBlockPage(app), true);
    assert.equal(isOnBlockPage(app, 2), false);
    await setTo(app, key, true);
    await go(app, page);
    assert.equal(isOnBlockPage(app), true);
    await setTo(app, otherKey, false);
    assert.equal(isOnBlockPage(app, 2), true);
  }
});

// Enough of a page to run the built block page's script.
class PageElement extends Element {
  constructor(tag) {
    super();
    this.tag = tag;
    this.hidden = false;
    this.value = '';
    this.textContent = '';
  }
  insert(offset, items) {
    for (const item of items) {
      item.remove?.();
      item.parentNode = this.parentNode;
    }
    const siblings = this.parentNode.children;
    siblings.splice(siblings.indexOf(this) + offset, 0, ...items);
  }
  before(...items) {
    this.insert(0, items);
  }
  after(...items) {
    this.insert(1, items);
  }
  toggleAttribute(name, on) {
    this[name] = on;
  }
  focus() {}
  find(test) {
    for (const child of this.children) {
      const found = test(child) ? child : child.find?.(test);
      if (found) return found;
    }
    return undefined;
  }
}

async function openBlockPage(destination, stored = {}, reply = { ok: true }) {
  const { code, chunks } = await inlineChunks(
    await source('dist/assets/blocked.js'),
  );
  const main = new PageElement('main');
  const parts = {
    '#blocked-title': new PageElement('h1'),
    '#timer-note': new PageElement('p'),
    '#continue-site': new PageElement('button'),
  };
  main.append(...Object.values(parts));
  const location = {
    search: '?destination=' + encodeURIComponent(destination),
    href: 'blocked.html',
  };
  const sent = [];
  const writes = [];
  vm.runInNewContext(code, {
    chunks,
    console,
    URL,
    URLSearchParams,
    setInterval: () => 0,
    clearInterval() {},
    setTimeout: () => 0,
    window: { location },
    location,
    document: {
      visibilityState: 'visible',
      addEventListener() {},
      querySelector: (selector) => parts[selector] ?? null,
      createElement: (tag) => new PageElement(tag),
    },
    chrome: {
      runtime: {
        sendMessage: async (message) => {
          sent.push(structuredClone(message));
          return reply;
        },
      },
      storage: {
        local: {
          get: async () => stored,
          set: async (values) => writes.push(values),
        },
      },
    },
  });
  await new Promise((resolve) => setImmediate(resolve));
  return {
    main,
    location,
    sent,
    writes,
    continueButton: parts['#continue-site'],
    offer: main.find((item) => /^Just this/.test(item.textContent)),
    form: main.find((item) => item.tag === 'form'),
  };
}

test('the block page offers a pass for one page, also with Continue gone', async () => {
  const hurdles = {
    cooldown: { on: true, minutes: 30 },
    cooldownVisits: { running: false, ended: Date.now() },
    passCap: { on: true, count: 1 },
    passCapUses: { day: localDay(), count: 1 },
    forcedWait: { on: true, start: 60 },
    typedCommitment: { on: true },
  };
  for (const [destination, label] of [
    [passVideo, 'Just this video'],
    [passPost, 'Just this post'],
  ]) {
    const page = await openBlockPage(destination, hurdles);
    assert.equal(page.continueButton.hidden, true);
    assert.equal(page.offer.textContent, label);
    assert.equal(page.offer.hidden, false);
    assert.notEqual(page.offer.disabled, true);
    assert.equal(page.form.hidden, true);
    page.offer.events.click();
    assert.equal(page.form.hidden, false);

    const input = page.form.find((item) => item.tag === 'input');
    const submit = () => page.form.events.submit({ preventDefault() {} });
    input.value = '   short   ';
    await submit();
    assert.deepEqual(page.sent, []);
    input.value = 'Need this for work';
    await submit();
    assert.deepEqual(page.sent, [
      { type: 'open-page-pass', destination, reason: 'Need this for work' },
    ]);
    assert.equal(page.location.href, destination);
    assert.deepEqual(page.writes, []);
  }
  for (const destination of [
    'https://www.youtube.com/',
    'https://www.reddit.com/r/test/',
  ]) {
    const page = await openBlockPage(destination);
    assert.equal(page.offer, undefined);
    assert.equal(page.form, undefined);
  }
});

test('the block page has no pass offer while that site has it turned off', async () => {
  const off = { ytPagePass: false };
  const video = await openBlockPage(passVideo, off);
  assert.equal(video.offer, undefined);
  assert.equal(video.form, undefined);
  assert.equal(video.continueButton.hidden, false);
  const post = await openBlockPage(passPost, off);
  assert.equal(post.offer.textContent, 'Just this post');
  assert.equal(
    (await openBlockPage(passPost, { redditPagePass: false })).offer,
    undefined,
  );
});

test('the page pass reason shows how many characters count so far', async () => {
  const page = await openBlockPage(passVideo);
  page.offer.events.click();
  const input = page.form.find((item) => item.tag === 'input');
  const counter = page.form.find((item) => item.id === 'page-pass-count');
  assert.equal(counter.textContent, '0 of 10 characters');
  for (const [typed, shown] of [
    ['Need', '4 of 10 characters'],
    ['   a     b   ', '3 of 10 characters'],
    ['Need this!', '10 characters'],
    ['Need this for work', '18 characters'],
    ['', '0 of 10 characters'],
  ]) {
    input.value = typed;
    input.events.input();
    assert.equal(counter.textContent, shown);
  }
});

test('the block page stays put when the worker refuses the pass', async () => {
  const page = await openBlockPage(
    passVideo,
    {},
    { ok: false, error: 'Refused.' },
  );
  page.offer.events.click();
  page.form.find((item) => item.tag === 'input').value = 'Need this for work';
  await page.form.events.submit({ preventDefault() {} });
  assert.equal(page.location.href, 'blocked.html');
  assert.ok(page.form.find((item) => item.textContent === 'Refused.'));
});
