// window.onurlchange: observa mudancas de URL em SPA via chrome.webNavigation
// e transmite aos userscripts da aba/frame.
import { broadcastUrlChange } from './values.js';

const lastUrls = new Map();

function keyOf(tabId, frameId) {
  return `${tabId}:${frameId ?? 0}`;
}

function emitChange(details) {
  if (details.tabId == null || details.tabId < 0) return;
  const key = keyOf(details.tabId, details.frameId);
  const oldURL = lastUrls.get(key) || details.url;
  lastUrls.set(key, details.url);
  if (oldURL === details.url) return;
  broadcastUrlChange(details.tabId, details.frameId ?? 0, { oldURL, newURL: details.url });
}

if (typeof chrome !== 'undefined' && chrome.webNavigation) {
  chrome.webNavigation.onCommitted?.addListener((details) => {
    if (details.tabId == null || details.tabId < 0) return;
    lastUrls.set(keyOf(details.tabId, details.frameId), details.url);
  });
  chrome.webNavigation.onHistoryStateUpdated?.addListener(emitChange);
  chrome.webNavigation.onReferenceFragmentUpdated?.addListener(emitChange);
}

if (typeof chrome !== 'undefined' && chrome.tabs?.onRemoved) {
  chrome.tabs.onRemoved.addListener((tabId) => {
    for (const key of Array.from(lastUrls.keys())) {
      if (key.startsWith(`${tabId}:`)) lastUrls.delete(key);
    }
  });
}
