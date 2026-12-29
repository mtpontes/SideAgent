// GM_notification via chrome.notifications.
import { registerMethod, nextInternalId } from './bridge.js';
import { sendCallback } from './values.js';

const notifications = new Map();

function cleanup(id) {
  const rec = notifications.get(id);
  if (!rec) return;
  if (rec.timeoutTimer) clearTimeout(rec.timeoutTimer);
  notifications.delete(id);
}

async function handleNotification(args, ctx, record) {
  const details = args?.details && typeof args.details === 'object' ? args.details : {};
  const id = `sideagent-${nextInternalId('n')}`;
  const rec = {
    id,
    scriptId: record.id,
    callbackId: String(args?.id ?? ''),
    tabId: ctx.tabId,
    frameId: ctx.frameId,
    details,
    timeoutTimer: null,
  };
  notifications.set(id, rec);
  const options = {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon128.png'),
    title: String(details.title || 'SideAgent'),
    message: String(details.text || details.title || ' '),
    silent: Boolean(details.silent),
  };
  if (details.image) options.imageUrl = String(details.image);
  try {
    await chrome.notifications.create(id, options);
  } catch (e) {
    cleanup(id);
    throw e;
  }
  if (Number(details.timeout) > 0) {
    rec.timeoutTimer = setTimeout(() => {
      chrome.notifications.clear(id).catch(() => {});
    }, Number(details.timeout));
  }
  return { id };
}

if (typeof chrome !== 'undefined' && chrome.notifications?.onClicked) {
  chrome.notifications.onClicked.addListener((id) => {
    const rec = notifications.get(id);
    if (!rec) return;
    if (rec.details?.url) {
      try { chrome.tabs.create({ url: String(rec.details.url) }); } catch { /* ignore */ }
    }
    sendCallback(rec.scriptId, rec.callbackId, 'click', { type: 'click' }, {
      tabId: rec.tabId,
      frameId: rec.frameId,
    });
    chrome.notifications.clear(id).catch(() => {});
  });
  chrome.notifications.onClosed.addListener((id) => {
    const rec = notifications.get(id);
    if (!rec) return;
    sendCallback(rec.scriptId, rec.callbackId, 'close', {}, {
      tabId: rec.tabId,
      frameId: rec.frameId,
    });
    cleanup(id);
  });
}

registerMethod('notification', handleNotification);
