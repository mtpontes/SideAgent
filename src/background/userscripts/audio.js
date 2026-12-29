// GM_audio: estado de audio/mute da aba via chrome.tabs + eventos onUpdated.
import { registerMethod } from './bridge.js';
import { sendCallback } from './values.js';

const listeners = new Map(); // key -> { scriptId, tabId, frameId, id }

function listenerKey(scriptId, tabId, frameId, id) {
  return `${scriptId}:${tabId ?? -1}:${frameId ?? 0}:${id}`;
}

function tabState(tab) {
  const state = {
    isMuted: Boolean(tab?.mutedInfo?.muted),
    isAudible: Boolean(tab?.audible),
  };
  if (tab?.mutedInfo?.reason) state.muteReason = tab.mutedInfo.reason;
  return state;
}

async function handleSetMute(args, ctx) {
  const details = args?.details && typeof args.details === 'object' ? args.details : {};
  if (typeof details.isMuted !== 'boolean') throw new Error('GM_audio.setMute requer { isMuted: boolean }');
  if (ctx.tabId == null) throw new Error('Sem aba ativa');
  await chrome.tabs.update(ctx.tabId, { muted: details.isMuted });
  return { ok: true };
}

async function handleGetState(_args, ctx) {
  if (ctx.tabId == null) throw new Error('Sem aba ativa');
  const tab = await chrome.tabs.get(ctx.tabId);
  return tabState(tab);
}

function handleAddListener(args, ctx, record) {
  const id = String(args?.id || '');
  if (!id) throw new Error('audio.addListener sem id');
  const key = listenerKey(record.id, ctx.tabId, ctx.frameId, id);
  listeners.set(key, {
    scriptId: record.id,
    tabId: ctx.tabId ?? -1,
    frameId: ctx.frameId ?? 0,
    id,
  });
  return { ok: true };
}

function handleRemoveListener(args, ctx, record) {
  const id = args?.id != null ? String(args.id) : null;
  for (const [key, entry] of Array.from(listeners.entries())) {
    if (entry.scriptId !== record.id) continue;
    if (entry.tabId !== (ctx.tabId ?? -1) || entry.frameId !== (ctx.frameId ?? 0)) continue;
    if (id != null && entry.id !== id) continue;
    listeners.delete(key);
  }
  return { ok: true };
}

function emitAudioState(tabId, tab) {
  const state = tabState(tab);
  const event = {
    muted: tab?.mutedInfo?.muted ? (tab.mutedInfo.reason || 'extension') : false,
    audible: state.isAudible,
  };
  for (const entry of listeners.values()) {
    if (entry.tabId !== tabId) continue;
    sendCallback(entry.scriptId, entry.id, 'audio', event, {
      tabId: entry.tabId,
      frameId: entry.frameId,
    });
  }
}

if (typeof chrome !== 'undefined' && chrome.tabs?.onUpdated) {
  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (!('mutedInfo' in changeInfo) && changeInfo.audible === undefined) return;
    emitAudioState(tabId, tab);
  });
}

if (typeof chrome !== 'undefined' && chrome.tabs?.onRemoved) {
  chrome.tabs.onRemoved.addListener((tabId) => {
    for (const [key, entry] of Array.from(listeners.entries())) {
      if (entry.tabId === tabId) listeners.delete(key);
    }
  });
}

registerMethod('audio.setMute', handleSetMute);
registerMethod('audio.getState', handleGetState);
registerMethod('audio.addListener', handleAddListener);
registerMethod('audio.removeListener', handleRemoveListener);
