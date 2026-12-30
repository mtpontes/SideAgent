// Abas (Fase 14.1): serializacao e validacao puras de chrome.tabs.
// ponytail: sem chrome/DOM; a ponte com chrome.tabs vive em sidebar/tabs-tools.js.
export function summarizeTab(tab) {
  if (!tab || typeof tab !== 'object') return null;
  return {
    id: tab.id ?? null,
    title: String(tab.title || ''),
    url: String(tab.url || ''),
    active: Boolean(tab.active),
    index: Number.isFinite(tab.index) ? tab.index : null,
    windowId: Number.isFinite(tab.windowId) ? tab.windowId : null,
    status: String(tab.status || ''),
  };
}

export function isWebUrl(raw) {
  try {
    const url = new URL(String(raw || ''));
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function parseTabId(raw) {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}
