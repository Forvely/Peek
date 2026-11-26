import { DEFAULT_SETTINGS } from './shared/settings';

// Register listeners at module scope: Chrome can suspend and restart this worker.
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    void chrome.storage.local.set(DEFAULT_SETTINGS).catch(console.error);
  }
});

// chrome.tabs.onActivated.addListener(function (activeInfo) {
//   chrome.tabs.get(activeInfo.tabId, function (tab) {
//     console.log("Active tab:", tab);
//   });
// });
// chrome.tabs.onUpdated.addListener(function (_tabId, changeInfo, tab) {
//   if (changeInfo.url) {
//     console.log("URL changed:", changeInfo.url, tab);
//   }
// });

function checkBlacklist(tab: chrome.tabs.Tab) {
  if (!tab.url) return;
  const hostname = new URL(tab.url).hostname;
  const blacklist = ["youtube.com", "reddit.com"];
  const blocked = blacklist.some(
    (site) => hostname === site || hostname.endsWith("." + site) 
  );
  if (blocked) {
    var encodedUrl = encodeURIComponent(tab.url);
    chrome.tabs.update(tab.id!, {
      url: chrome.runtime.getURL("blocked.html?destination=" + encodedUrl)
    });
  }
}
chrome.tabs.onActivated.addListener(function (activeInfo) {
  chrome.tabs.get(activeInfo.tabId, checkBlacklist)
});
chrome.tabs.onUpdated.addListener(function (_tabId, changeInfo, tab) {
  if (changeInfo.url) {
    checkBlacklist(tab);
  }
});
