import {
  BLACKLIST_KEY,
  getBlacklist,
  blacklistedSite,
  getChannel,
  isBlacklisted,
  isWhitelisted,
  readBlacklist,
  setAllowedSubreddits,
  setBlacklist,
  setWhitelist,
  sitePatterns,
} from './shared/blacklist';
import { CHANNELS_KEY, isVideoUrl, readChannels } from './shared/channels';
import { SUBREDDITS_KEY, readSubreddits } from './shared/subreddits';
import { readTimer, settleTimer } from './shared/site-timer';
import type { SiteTimer } from './shared/site-timer';
import {
  SAVE_HOMEPAGES_KEY,
  SAVE_TABS_KEY,
  addSavedTabGroup,
  readSaveTabSettings,
} from './shared/saved-tabs';
import { SCHEDULE_KEY, isBlockingTime, readSchedule } from './shared/schedule';
import {
  PASS_CAP_KEY,
  PASS_USES_KEY,
  passesLeft,
  readPassCap,
  readPassUses,
} from './shared/pass-cap';
import { today } from './shared/forced-wait';
import { LOCK_IN_KEY, readLockIn } from './shared/lock-in';
import {
  KEEP_TIMER_FOR_AUDIO_KEY,
  YT_TIMER_ONLY_WITH_AUDIO_KEY,
  playsSound,
  readKeepTimerForAudio,
} from './shared/audio-timer';
import { TIMER_RESET_KEY, readTimerResetHours } from './shared/timer-reset';
import {
  COOLDOWN_KEY,
  COOLDOWN_VISITS_KEY,
  cooldownEndsAt,
  readCooldown,
  readCooldownVisits,
} from './shared/cooldown';
import {
  PAGE_PASSES_KEY,
  PAGE_PASS_ON_KEYS,
  passReasonMet,
  readPagePassOn,
  singlePage,
} from './shared/page-pass';
import type { PagePasses } from './shared/page-pass';

let timer: SiteTimer | null = null;
let schedule = readSchedule(undefined);
let keepTimerForAudio = false;
let ytTimerOnlyWithAudio = false;
let timerResetHours = 0;
let work: Promise<unknown> = Promise.resolve();

// Cached copy of the stored blacklist; cleared whenever the options page saves a new one.
let blacklistLoad: Promise<void> | null = null;
function loadBlacklist(): Promise<void> {
  blacklistLoad ??= chrome.storage.local
    .get([
      BLACKLIST_KEY,
      CHANNELS_KEY,
      SUBREDDITS_KEY,
      SCHEDULE_KEY,
      KEEP_TIMER_FOR_AUDIO_KEY,
      YT_TIMER_ONLY_WITH_AUDIO_KEY,
      TIMER_RESET_KEY,
    ])
    .then((values) => {
      setBlacklist(readBlacklist(values[BLACKLIST_KEY]));
      setWhitelist(readChannels(values[CHANNELS_KEY]).map((c) => c.handle));
      setAllowedSubreddits(
        readSubreddits(values[SUBREDDITS_KEY]).map((sub) => sub.name),
      );
      schedule = readSchedule(values[SCHEDULE_KEY]);
      keepTimerForAudio = readKeepTimerForAudio(
        values[KEEP_TIMER_FOR_AUDIO_KEY],
      );
      ytTimerOnlyWithAudio = values[YT_TIMER_ONLY_WITH_AUDIO_KEY] === true;
      timerResetHours = readTimerResetHours(values[TIMER_RESET_KEY]);
    })
    .catch((error: unknown) => {
      blacklistLoad = null;
      throw error;
    });
  return blacklistLoad;
}

// The countdown overlay runs on blacklisted sites the user has granted access to.
const OVERLAY_ID = 'site-timer-overlay';
const YOUTUBE_CLEANUP_ID = 'youtube-cleanup';
const INSTAGRAM_CLEANUP_ID = 'instagram-cleanup';
let overlaySync: Promise<unknown> = Promise.resolve();
function syncOverlayScript() {
  overlaySync = overlaySync
    .then(async () => {
      await loadBlacklist();
      const matches = getBlacklist().flatMap(sitePatterns);
      const registered = await chrome.scripting.getRegisteredContentScripts({
        ids: [OVERLAY_ID, YOUTUBE_CLEANUP_ID, INSTAGRAM_CLEANUP_ID],
      });
      if (registered.length)
        await chrome.scripting.unregisterContentScripts({
          ids: registered.map((script) => script.id),
        });
      const scripts: chrome.scripting.RegisteredContentScript[] = [];
      if (matches.length)
        scripts.push({
          id: OVERLAY_ID,
          matches,
          js: ['assets/siteTimerOverlay.js'],
          runAt: 'document_idle',
        });
      // The YouTube cleanup switches live in YouTube's advanced settings, which
      // only show while YouTube is blocked, so the script follows the same rule.
      if (getBlacklist().includes('youtube.com'))
        scripts.push({
          id: YOUTUBE_CLEANUP_ID,
          matches: sitePatterns('youtube.com'),
          js: ['assets/youtubeCleanup.js'],
          runAt: 'document_start',
        });
      if (getBlacklist().includes('instagram.com'))
        scripts.push({
          id: INSTAGRAM_CLEANUP_ID,
          matches: sitePatterns('instagram.com'),
          js: ['assets/instagramCleanup.js'],
          runAt: 'document_start',
        });
      if (scripts.length)
        await chrome.scripting.registerContentScripts(scripts);
    })
    .catch(console.error);
}

// Serialize tab events and messages so simultaneous tabs cannot spend time twice.
function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const next = work.then(task);
  work = next.catch(console.error);
  return next;
}

async function loadTimer() {
  if (timer) return;
  const session = await chrome.storage.session.get('siteTimer');
  timer = readTimer(session.siteTimer);
  if (!timer) {
    const local = await chrome.storage.local.get('siteTimer');
    const saved = readTimer(local.siteTimer);
    // Session storage disappears on browser restart: time offline must not be deducted.
    timer = {
      remainingMs: saved?.remainingMs ?? 0,
      activeTabId: null,
      activeSince: null,
      ...(saved?.locked && { locked: true }),
      usedAt: saved?.usedAt,
    };
  }
}

async function persistTimer() {
  await chrome.storage.session.set({ siteTimer: timer });
  await chrome.storage.local.set({
    siteTimer: {
      remainingMs: timer!.remainingMs,
      ...(timer!.locked && { locked: true }),
      usedAt: timer!.usedAt,
    },
  });
}

// One-page passes by tab, cached from session storage.
let pagePasses: PagePasses | null = null;
async function loadPagePasses(): Promise<PagePasses> {
  pagePasses ??=
    ((await chrome.storage.session.get(PAGE_PASSES_KEY))[PAGE_PASSES_KEY] as
      PagePasses | undefined) ?? {};
  return pagePasses;
}

// Sets a tab's pass, or ends it when there's no page.
async function setPagePass(tabId: number, page?: string) {
  const { [tabId]: current, ...others } = await loadPagePasses();
  if (current === page) return;
  const next = page ? { ...others, [tabId]: page } : others;
  await chrome.storage.session.set({ [PAGE_PASSES_KEY]: next });
  pagePasses = next;
}

// Ends every tab's pass for a video, or for a post.
async function endPagePasses(noun: string) {
  for (const [tabId, page] of Object.entries(await loadPagePasses()))
    if (page.startsWith(noun + ':')) await setPagePass(Number(tabId));
}

async function hasPagePass(tab: chrome.tabs.Tab): Promise<boolean> {
  const page = singlePage(tab.url)?.key;
  return (
    page !== undefined &&
    tab.id !== undefined &&
    (await loadPagePasses())[tab.id] === page
  );
}

// Outside the schedule nothing is blocked and the timer does not count down.
// A tab on the page its one-page pass is for is open and uses no time either.
async function needsTimer(tab: chrome.tabs.Tab | undefined): Promise<boolean> {
  return (
    tab !== undefined &&
    isBlockingTime(schedule, new Date()) &&
    isBlacklisted(tab.url) &&
    !(await hasPagePass(tab)) &&
    !(await isWhitelisted(tab.url))
  );
}

async function redirect(tab: chrome.tabs.Tab) {
  if (tab.id === undefined || !(await needsTimer(tab))) return;
  try {
    const currentTab = await chrome.tabs.get(tab.id);
    if (currentTab.url !== tab.url) return;
  } catch {
    return;
  }
  const url = new URL(chrome.runtime.getURL('blocked.html'));
  url.searchParams.set('destination', tab.url!);
  try {
    await chrome.tabs.update(tab.id, { url: url.href });
  } catch {
    /* The tab may have closed while this operation was queued. */
  }
}

// A visit covers every blocked site, so tabs still waiting on the block page
// (such as restored ones) open too, instead of each needing its own Continue.
async function openWaitingTabs(exceptTabId: number | undefined) {
  const blockedPage = chrome.runtime.getURL('blocked.html');
  const tabs = await chrome.tabs.query({});
  await Promise.all(
    tabs.map(async (tab) => {
      if (tab.id === undefined || tab.id === exceptTabId) return;
      if (!tab.url?.startsWith(blockedPage + '?')) return;
      const url = new URL(tab.url).searchParams.get('destination');
      if (!url || !/^https?:/.test(url)) return;
      // The tab may have closed in the meantime.
      await chrome.tabs.update(tab.id, { url }).catch(() => {});
    }),
  );
}

function isHomepage(url: string | undefined) {
  try {
    return new URL(url!).pathname === '/';
  } catch {
    return false;
  }
}

// When the allowance runs out, the blocked tabs are closed and (unless turned off)
// saved as one group the popup can restore. Windows that would be left empty get a new tab first.
async function closeAndSave(tabs: chrome.tabs.Tab[]) {
  const affected = await saveBlockedTabs(tabs);
  if (!affected.length) return;
  const closing = new Set(affected.map((tab) => tab.id));
  const windows = new Set(affected.map((tab) => tab.windowId));
  for (const windowId of windows) {
    if (tabs.every((tab) => tab.windowId !== windowId || closing.has(tab.id)))
      await chrome.tabs.create({ windowId, active: true }).catch(() => {});
  }
  await chrome.tabs.remove([...closing] as number[]).catch(console.error);
}

// Saves the blocked tabs among these and returns them, saved or not.
async function saveBlockedTabs(tabs: chrome.tabs.Tab[]) {
  // Checked together: each YouTube video may need a channel lookup.
  const needed = await Promise.all(tabs.map(needsTimer));
  const affected = tabs.filter((tab, i) => tab.id !== undefined && needed[i]);
  if (!affected.length) return affected;
  // Saving can be turned off on the options page. A site's bare homepage
  // (no video, post or other page open) is only saved when asked for.
  const settings = readSaveTabSettings(
    await chrome.storage.local.get([SAVE_TABS_KEY, SAVE_HOMEPAGES_KEY]),
  );
  const toSave = settings.saveTabs
    ? affected
        .filter((tab) => settings.saveHomepages || !isHomepage(tab.url))
        .map((tab) => ({
          url: tab.url!,
          title: tab.title ?? tab.url!,
          ...(tab.favIconUrl ? { favIconUrl: tab.favIconUrl } : {}),
        }))
    : [];
  if (toSave.length) await addSavedTabGroup(toSave);
  return affected;
}

// The popup's dev-build "Save open tabs" button, to test saved tabs without
// waiting for the timer to run out. Tabs stay open. Not gated on the build mode
// here because the tests run this file outside a module, where import.meta fails.
chrome.runtime.onMessage.addListener((message: unknown, sender) => {
  if (
    sender.id !== chrome.runtime.id ||
    (message as { type?: unknown })?.type !== 'dev-save-tabs'
  )
    return;
  void enqueue(async () => {
    await loadBlacklist();
    await saveBlockedTabs(await chrome.tabs.query({}));
  });
});

// The visit just ended: the cooldown starts now.
async function endVisit(now = Date.now()) {
  const visits = readCooldownVisits(
    (await chrome.storage.local.get(COOLDOWN_VISITS_KEY))[COOLDOWN_VISITS_KEY],
  );
  if (!visits.running) return;
  await chrome.storage.local.set({
    [COOLDOWN_VISITS_KEY]: { running: false, ended: now },
  });
}

async function reconcile() {
  await loadBlacklist();
  await loadTimer();
  const now = Date.now();
  // Time saved before usedAt existed starts its wait now.
  if (timer!.activeSince !== null) timer!.usedAt = now;
  const usedAt = (timer!.usedAt ??= now);
  const resetAt = usedAt + timerResetHours * 3600000;
  if (timerResetHours && timer!.remainingMs > 0 && now >= resetAt) {
    // The visit ended when the wait did, even if Chrome was closed then.
    await endVisit(resetAt);
    timer = { remainingMs: 0, activeTabId: null, activeSince: null };
  }
  const before = timer!.remainingMs;
  timer = settleTimer(timer!, now);
  const [tabs, focusedWindow] = await Promise.all([
    chrome.tabs.query({}),
    chrome.windows.getLastFocused().catch(() => null),
  ]);
  const candidate = focusedWindow?.focused
    ? tabs.find(
        (tab) =>
          tab.windowId === focusedWindow.id &&
          tab.active &&
          isBlacklisted(tab.url),
      )
    : undefined;
  // With the YouTube setting on, looking at a silent YouTube tab uses no time.
  const paused =
    ytTimerOnlyWithAudio &&
    candidate !== undefined &&
    blacklistedSite(candidate.url) === 'youtube.com' &&
    !playsSound(candidate);
  let active =
    candidate && !paused && (await needsTimer(candidate))
      ? candidate
      : undefined;
  // With the audio setting on, a blocked tab playing sound keeps the timer
  // going while you look at something else.
  if (!active && keepTimerForAudio)
    for (const tab of tabs)
      if (
        playsSound(tab) &&
        isBlacklisted(tab.url) &&
        (await needsTimer(tab))
      ) {
        active = tab;
        break;
      }
  timer.activeTabId = timer.remainingMs > 0 ? (active?.id ?? null) : null;
  timer.activeSince = timer.activeTabId === null ? null : now;
  await persistTimer();
  // A tab in the background doesn't poll the timer, so wake up when it runs out.
  if (timer.activeTabId === null) await chrome.alarms.clear(EXPIRE_ALARM);
  else
    await chrome.alarms.create(EXPIRE_ALARM, {
      when: now + timer.remainingMs,
    });
  if (timer.remainingMs === 0) {
    // Running out just now closes and saves; otherwise blocked tabs are redirected.
    if (before > 0) {
      await endVisit(now);
      await closeAndSave(tabs);
    } else
      await Promise.all(
        tabs.filter((tab) => isBlacklisted(tab.url)).map(redirect),
      );
  }
  return timer;
}

const EXPIRE_ALARM = 'expire';

function updateTimer() {
  void enqueue(reconcile).catch(console.error);
}

chrome.runtime.onInstalled.addListener(updateTimer);
chrome.runtime.onStartup.addListener(updateTimer);
chrome.tabs.onActivated.addListener(updateTimer);
chrome.tabs.onUpdated.addListener((id, changes) => {
  // Also fires when a page changes its URL without loading. Judged on the URL in
  // the event, so leaving and coming straight back still ends the pass.
  const { url } = changes;
  if (url)
    void enqueue(async () => {
      if ((await loadPagePasses())[id] !== singlePage(url)?.key)
        await setPagePass(id);
    }).catch(console.error);
  if (
    changes.url ||
    changes.status === 'complete' ||
    changes.audible !== undefined ||
    changes.mutedInfo
  )
    updateTimer();
});
chrome.tabs.onRemoved.addListener((id) => {
  void enqueue(() => setPagePass(id)).catch(console.error);
  updateTimer();
});
// Chrome can give a tab a new id when it unloads it to save memory.
chrome.tabs.onReplaced.addListener((id, oldId) => {
  void enqueue(async () => {
    const page = (await loadPagePasses())[oldId];
    await setPagePass(oldId);
    await setPagePass(id, page);
  }).catch(console.error);
  updateTimer();
});
chrome.windows.onFocusChanged.addListener(updateTimer);
// Recheck each minute so blocking starts and stops on schedule without a tab event.
chrome.alarms.create('schedule', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(updateTimer);
// Turning a site's one-page passes off also blocks the pages they opened.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  for (const [noun, key] of Object.entries(PAGE_PASS_ON_KEYS)) {
    if (!changes[key] || readPagePassOn(changes[key].newValue)) continue;
    void enqueue(() => endPagePasses(noun)).catch(console.error);
    updateTimer();
  }
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (
    area !== 'local' ||
    (!changes[BLACKLIST_KEY] &&
      !changes[CHANNELS_KEY] &&
      !changes[SUBREDDITS_KEY] &&
      !changes[SCHEDULE_KEY] &&
      !changes[KEEP_TIMER_FOR_AUDIO_KEY] &&
      !changes[YT_TIMER_ONLY_WITH_AUDIO_KEY] &&
      !changes[TIMER_RESET_KEY])
  )
    return;
  blacklistLoad = null;
  if (changes[BLACKLIST_KEY]) syncOverlayScript();
  // Newly listed sites that are already open get blocked right away.
  updateTimer();
});

// The popup and options page resolve a video link to its channel through the worker,
// which already has access to YouTube's oEmbed lookup.
chrome.runtime.onMessage.addListener(
  (message: unknown, sender, sendResponse) => {
    if (
      !message ||
      typeof message !== 'object' ||
      !('type' in message) ||
      message.type !== 'lookup-channel'
    )
      return;
    const extensionPage = sender.url?.startsWith(chrome.runtime.getURL(''));
    const url = (message as { url?: unknown }).url;
    if (
      sender.id !== chrome.runtime.id ||
      !extensionPage ||
      typeof url !== 'string' ||
      !isVideoUrl(url)
    ) {
      sendResponse({ ok: false });
      return;
    }
    getChannel(url).then(
      (channel) => sendResponse({ ok: true, ...channel }),
      () => sendResponse({ ok: false }),
    );
    return true;
  },
);

function fromBlockPage(sender: chrome.runtime.MessageSender): boolean {
  if (sender.id !== chrome.runtime.id || !sender.url) return false;
  const blockedPage = new URL(chrome.runtime.getURL('blocked.html'));
  const page = new URL(sender.url);
  return (
    page.origin === blockedPage.origin && page.pathname === blockedPage.pathname
  );
}

// "Just this video" or "Just this post" on the block page. Skips the cooldown and
// the pass cap on purpose, and never touches the timer. The reason is only checked,
// not stored. The asking tab opens the page once it has the reply.
chrome.runtime.onMessage.addListener(
  (message: unknown, sender, sendResponse) => {
    const request = message as {
      type?: unknown;
      destination?: unknown;
      reason?: unknown;
    } | null;
    if (request?.type !== 'open-page-pass') return;
    void enqueue(async () => {
      await loadBlacklist();
      const url =
        typeof request.destination === 'string'
          ? request.destination
          : undefined;
      const page = singlePage(url);
      const tabId = sender.tab?.id;
      if (
        !fromBlockPage(sender) ||
        tabId === undefined ||
        !page ||
        !isBlacklisted(url) ||
        !passReasonMet(request.reason)
      )
        return { ok: false, error: 'This page can’t be opened on its own.' };
      const onKey = PAGE_PASS_ON_KEYS[page.noun];
      const stored = await chrome.storage.local.get(onKey);
      if (!readPagePassOn(stored[onKey]))
        return { ok: false, error: 'This is turned off in the settings.' };
      await setPagePass(tabId, page.key);
      return { ok: true };
    }).then(sendResponse, () =>
      sendResponse({ ok: false, error: 'Could not open it. Try again.' }),
    );
    return true;
  },
);

chrome.runtime.onMessage.addListener(
  (message: unknown, sender, sendResponse) => {
    if (!message || typeof message !== 'object' || !('type' in message)) return;
    if (
      message.type !== 'start-site-timer' &&
      message.type !== 'get-site-timer' &&
      message.type !== 'reset-site-timer'
    )
      return;
    if (
      sender.id !== chrome.runtime.id ||
      (sender.frameId !== undefined && sender.frameId !== 0)
    )
      return;
    const request = message as {
      type: string;
      durationMs?: unknown;
      destination?: unknown;
    };
    void enqueue(async () => {
      await loadBlacklist();
      if (request.type !== 'get-site-timer') await reconcile();
      // A lock-in session can be cleared, but not swapped for another visit.
      if (
        request.type === 'start-site-timer' &&
        timer!.locked &&
        timer!.remainingMs > 0
      )
        return {
          ok: false,
          error: 'Locked in until this visit runs out or is cleared.',
        };
      if (request.type === 'start-site-timer') {
        if (
          !fromBlockPage(sender) ||
          typeof request.destination !== 'string' ||
          !isBlacklisted(request.destination) ||
          typeof request.durationMs !== 'number' ||
          !Number.isFinite(request.durationMs) ||
          request.durationMs <= 0 ||
          request.durationMs > 86400000
        ) {
          throw new Error('Invalid timer request.');
        }
        // Checked here, not only on the block page, so the cap can't be skipped.
        const stored = await chrome.storage.local.get([
          PASS_CAP_KEY,
          PASS_USES_KEY,
          COOLDOWN_KEY,
          COOLDOWN_VISITS_KEY,
        ]);
        const visits = readCooldownVisits(stored[COOLDOWN_VISITS_KEY]);
        if (
          cooldownEndsAt(readCooldown(stored[COOLDOWN_KEY]), visits, Date.now())
        )
          return { ok: false, error: 'Blocked sites are cooling down.' };
        const used = readPassUses(stored[PASS_USES_KEY]);
        if (passesLeft(readPassCap(stored[PASS_CAP_KEY]), used) === 0)
          return { ok: false, error: 'No passes left today.' };
        // Counted even while the cap is off, so turning it on mid-day is accurate.
        await chrome.storage.local.set({
          [PASS_USES_KEY]: {
            day: today(),
            count: used + 1,
          },
        });
        // The budget starts here, but only begins counting after navigation to a blocked site.
        const lockIn = readLockIn(
          (await chrome.storage.local.get(LOCK_IN_KEY))[LOCK_IN_KEY],
        );
        timer = {
          remainingMs: request.durationMs,
          activeTabId: null,
          activeSince: null,
          ...(lockIn.on && { locked: true }),
          usedAt: Date.now(),
        };
        await persistTimer();
        await chrome.storage.local.set({
          [COOLDOWN_VISITS_KEY]: { ...visits, running: true },
        });
        // The asking tab opens its own site once it has the reply.
        await openWaitingTabs(sender.tab?.id);
      }
      if (request.type === 'reset-site-timer') {
        const hadTime = timer!.remainingMs > 0;
        await endVisit();
        timer = {
          remainingMs: 0,
          activeTabId: null,
          activeSince: null,
        };
        await persistTimer();
        // Ending a visit early treats its tabs the same as running out.
        if (hadTime) await closeAndSave(await chrome.tabs.query({}));
      }
      const state = await reconcile();
      return {
        ok: true,
        remainingMs: state.remainingMs,
        running:
          state.activeTabId !== null && sender.tab?.id === state.activeTabId,
        blocked: await needsTimer(sender.tab),
      };
    }).then(sendResponse, () =>
      sendResponse({ ok: false, error: 'Could not update the site timer.' }),
    );
    return true;
  },
);

syncOverlayScript();
updateTimer();
