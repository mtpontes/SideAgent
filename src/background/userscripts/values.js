// Portas abertas de userscripts/companion, broadcast de valores e callbacks.
import * as store from './store.js';
import { scheduleSnapshotRefresh } from './registry.js';

const scriptPorts = new Map();
const companionPorts = new Map();
const portInfo = new WeakMap();

function addToMap(map, key, entry) {
  let set = map.get(key);
  if (!set) {
    set = new Set();
    map.set(key, set);
  }
  set.add(entry);
}

export function registerScriptPort(scriptId, port, sender) {
  const entry = {
    port,
    scriptId,
    tabId: sender.tab?.id ?? -1,
    frameId: sender.frameId ?? 0,
    documentId: sender.documentId ?? null,
    url: sender.url || '',
  };
  portInfo.set(port, { type: 'script', scriptId, entry });
  addToMap(scriptPorts, scriptId, entry);
}

export function registerCompanionPort(port, sender) {
  const tabId = sender.tab?.id ?? -1;
  const frameId = sender.frameId ?? 0;
  const documentId = sender.documentId ?? null;
  const entry = { port, tabId, frameId, documentId, url: sender.url || '' };
  portInfo.set(port, { type: 'companion', entry });
  const key = `${tabId}:${documentId || frameId}`;
  companionPorts.set(key, entry);
}

export function unregisterPort(port) {
  const info = portInfo.get(port);
  if (!info) return;
  portInfo.delete(port);
  if (info.type === 'script') {
    const set = scriptPorts.get(info.scriptId);
    if (set) {
      set.delete(info.entry);
      if (!set.size) scriptPorts.delete(info.scriptId);
    }
  } else if (info.type === 'companion') {
    const key = `${info.entry.tabId}:${info.entry.documentId || info.entry.frameId}`;
    const cur = companionPorts.get(key);
    if (cur && cur.port === port) companionPorts.delete(key);
  }
}

export function clearTabPorts(tabId) {
  for (const [scriptId, set] of Array.from(scriptPorts.entries())) {
    for (const entry of Array.from(set)) {
      if (entry.tabId === tabId) set.delete(entry);
    }
    if (!set.size) scriptPorts.delete(scriptId);
  }
  for (const [key, entry] of Array.from(companionPorts.entries())) {
    if (entry.tabId === tabId) companionPorts.delete(key);
  }
}

function safePost(port, msg) {
  try {
    port.postMessage(msg);
  } catch {
    // porta fechada; onDisconnect limpa
  }
}

export function broadcastValues(scriptId, updates) {
  if (!updates || !Object.keys(updates).length) return;
  const msg = { type: 'values', values: updates };
  for (const entry of scriptPorts.get(scriptId) || []) {
    safePost(entry.port, msg);
  }
  for (const entry of companionPorts.values()) {
    safePost(entry.port, { scriptId, message: msg });
  }
}

export async function setValue(scriptId, key, raw) {
  const res = await store.setValueRaw(scriptId, key, raw);
  if (res.changed) {
    broadcastValues(scriptId, { [key]: res.newRaw });
    scheduleSnapshotRefresh(scriptId);
  }
  return res;
}

export function broadcastUrlChange(tabId, frameId, data) {
  const msg = { type: 'urlchange', data };
  for (const set of scriptPorts.values()) {
    for (const entry of set) {
      if (entry.tabId === tabId && entry.frameId === (frameId ?? 0)) safePost(entry.port, msg);
    }
  }
  for (const entry of companionPorts.values()) {
    if (entry.tabId === tabId && entry.frameId === (frameId ?? 0)) {
      safePost(entry.port, { broadcast: msg });
    }
  }
}

export function sendCallback(scriptId, id, event, data, opts = {}) {
  const msg = { type: 'callback', id, event, data };
  const match = (entry) => (
    (opts.tabId == null || entry.tabId === opts.tabId)
    && (opts.frameId == null || entry.frameId === opts.frameId)
  );
  for (const entry of scriptPorts.get(scriptId) || []) {
    if (match(entry)) safePost(entry.port, msg);
  }
  for (const entry of companionPorts.values()) {
    if (match(entry)) safePost(entry.port, { scriptId, message: msg });
  }
}

export function hasScriptPort(scriptId) {
  return Boolean(scriptPorts.get(scriptId)?.size);
}
