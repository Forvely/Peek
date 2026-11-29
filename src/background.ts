import { DEFAULT_SETTINGS } from './shared/settings';
import { isBlacklisted } from './shared/blacklist';
import { readTimer, settleTimer } from './shared/site-timer';
import type { SiteTimer } from './shared/site-timer';

let timer: SiteTimer | null = null;
let work: Promise<unknown> = Promise.resolve();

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
    };
  }
}

async function persistTimer() {
  await chrome.storage.session.set({ siteTimer: timer });
  await chrome.storage.local.set({
    siteTimer: { remainingMs: timer!.remainingMs },
  });
}

async function redirect(tab: chrome.tabs.Tab) {
  if (tab.id === undefined || !isBlacklisted(tab.url)) return;
  const url = new URL(chrome.runtime.getURL('blocked.html'));
  url.searchParams.set('destination', tab.url!);
  try {
    await chrome.tabs.update(tab.id, { url: url.href });
  } catch {
    /* The tab may have closed while this operation was queued. */
  }
}

async function reconcile() {
  await loadTimer();
  const now = Date.now();
  timer = settleTimer(timer!, now);
  const [tabs, focusedWindow] = await Promise.all([
    chrome.tabs.query({}),
    chrome.windows.getLastFocused().catch(() => null),
  ]);
  const active = focusedWindow?.focused
    ? tabs.find(
        (tab) =>
          tab.windowId === focusedWindow.id &&
          tab.active &&
          isBlacklisted(tab.url),
      )
    : undefined;
  timer.activeTabId = timer.remainingMs > 0 ? (active?.id ?? null) : null;
  timer.activeSince = timer.activeTabId === null ? null : now;
  await persistTimer();
  if (timer.remainingMs === 0) {
    await Promise.all(
      tabs.filter((tab) => isBlacklisted(tab.url)).map(redirect),
    );
  }
  return timer;
}

function updateTimer() {
  void enqueue(reconcile).catch(console.error);
}

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install')
    void chrome.storage.local.set(DEFAULT_SETTINGS).catch(console.error);
  updateTimer();
});
chrome.runtime.onStartup.addListener(updateTimer);
chrome.tabs.onActivated.addListener(updateTimer);
chrome.tabs.onUpdated.addListener((_id, changes) => {
  if (changes.url || changes.status === 'complete') updateTimer();
});
chrome.tabs.onRemoved.addListener(updateTimer);
chrome.windows.onFocusChanged.addListener(updateTimer);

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
      if (request.type === 'start-site-timer') {
        const blockedPage = new URL(chrome.runtime.getURL('blocked.html'));
        const senderPage = sender.url ? new URL(sender.url) : null;
        if (
          !senderPage ||
          senderPage.origin !== blockedPage.origin ||
          senderPage.pathname !== blockedPage.pathname ||
          typeof request.destination !== 'string' ||
          !isBlacklisted(request.destination) ||
          typeof request.durationMs !== 'number' ||
          !Number.isFinite(request.durationMs) ||
          request.durationMs <= 0 ||
          request.durationMs > 86400000
        ) {
          throw new Error('Invalid timer request.');
        }
        // The budget starts here, but only begins counting after navigation to a blocked site.
        timer = {
          remainingMs: request.durationMs,
          activeTabId: null,
          activeSince: null,
        };
        await persistTimer();
      }
      if (request.type === 'reset-site-timer') {
        timer = {
          remainingMs: 0,
          activeTabId: null,
          activeSince: null,
        };
        await persistTimer();
      }
      const state = await reconcile();
      return {
        ok: true,
        remainingMs: state.remainingMs,
        running:
          state.activeTabId !== null && sender.tab?.id === state.activeTabId,
        blocked: isBlacklisted(sender.tab?.url),
      };
    }).then(sendResponse, () =>
      sendResponse({ ok: false, error: 'Could not update the site timer.' }),
    );
    return true;
  },
);

updateTimer();
