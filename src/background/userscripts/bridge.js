// Bridge de mensagens dos userscripts (requests, portas, callbacks, menus, tabs).
import { resolveGrants } from '../../core/gm-shim.js';
import * as store from './store.js';
import * as values from './values.js';
import { clipboardWrite } from './offscreen.js';

const methods = new Map();
const menuCommands = new Map();
const openedTabs = new Map();
const logBuffers = new Map();
const MAX_LOGS_PER_SCRIPT = 100;
let internalSeq = 0;

export function registerMethod(name, handler) {
  methods.set(name, handler);
}

export function nextInternalId(prefix = 'p') {
  return `${prefix}${++internalSeq}`;
}

function grantsFor(record) {
  return resolveGrants(record.meta?.grants || []);
}

function authorize(record, method) {
  if (!record) throw new Error('Script nao encontrado');
  if (record.enabled === false) throw new Error('Script desabilitado');
  const grants = grantsFor(record);
  const set = new Set(grants.apis.map((a) => a.canon));
  const need = (...names) => {
    if (!names.some((n) => set.has(n))) throw new Error(`Metodo ${method} nao autorizado para este script`);
  };
  switch (method) {
    case 'values.set':
      need('GM_setValue', 'GM_deleteValue', 'GM_setValues', 'GM_deleteValues');
      break;
    case 'xhr':
    case 'xhrAbort':
      need('GM_xmlhttpRequest');
      break;
    case 'download':
    case 'downloadAbort':
      need('GM_download');
      break;
    case 'tab.open':
    case 'tab.close':
      need('GM_openInTab');
      break;
    case 'clipboard':
      need('GM_setClipboard');
      break;
    case 'menu.register':
    case 'menu.unregister':
      need('GM_registerMenuCommand', 'GM_unregisterMenuCommand');
      break;
    case 'notification':
      need('GM_notification');
      break;
    case 'window.close':
      if (!grants.windowClose) throw new Error('window.close nao concedido');
      break;
    case 'window.focus':
      if (!grants.windowFocus) throw new Error('window.focus nao concedido');
      break;
    case 'audio.setMute':
    case 'audio.getState':
    case 'audio.addListener':
    case 'audio.removeListener':
      if (!grants.audio) throw new Error('GM_audio nao concedido');
      break;
    default:
      break;
  }
}

function contextKey(scriptId, ctx, id) {
  return `${scriptId}:${ctx.tabId ?? -1}:${ctx.frameId ?? 0}:${id}`;
}

function menuKey(scriptId, ctx) {
  return `${scriptId}:${ctx.tabId ?? -1}:${ctx.frameId ?? 0}`;
}

function cleanupTab(tabId) {
  values.clearTabPorts(tabId);
  for (const [key, list] of Array.from(menuCommands.entries())) {
    for (const [id, entry] of Array.from(list.entries())) {
      if (entry.tabId === tabId) list.delete(id);
    }
    if (!list.size) menuCommands.delete(key);
  }
  for (const [key, entry] of Array.from(openedTabs.entries())) {
    if (entry.tabId === tabId || entry.ctx.tabId === tabId) {
      openedTabs.delete(key);
    }
  }
  for (const key of Array.from(logBuffers.keys())) {
    if (key.startsWith(`${tabId}:`)) logBuffers.delete(key);
  }
}

function handleLog(args, ctx, record) {
  const rawArgs = Array.isArray(args?.args) ? args.args : [];
  const text = rawArgs
    .map((v) => {
      if (typeof v === 'string') return v;
      try { return JSON.stringify(v); } catch { return String(v); }
    })
    .join(' ')
    .slice(0, 2000);
  const key = `${ctx.tabId ?? -1}:${record.id}`;
  let list = logBuffers.get(key);
  if (!list) {
    list = [];
    logBuffers.set(key, list);
  }
  list.push({
    time: Date.now(),
    scriptId: record.id,
    scriptName: record.meta?.name || record.name || '',
    tabId: ctx.tabId ?? -1,
    frameId: ctx.frameId ?? 0,
    text,
  });
  if (list.length > MAX_LOGS_PER_SCRIPT) list.splice(0, list.length - MAX_LOGS_PER_SCRIPT);
  return { ok: true };
}

async function handleValuesSet(args, ctx, record) {
  return values.setValue(record.id, String(args?.key), args?.value ?? null);
}

async function handleTabOpen(args, ctx, record) {
  const opts = args?.options && typeof args.options === 'object' ? args.options : {};
  const activity = opts.active === true;
  const createProps = { url: String(args?.url || 'about:blank'), active: activity };
  if (typeof opts.insert === 'number' && opts.insert >= 0) createProps.index = opts.insert;
  const tab = await chrome.tabs.create(createProps);
  const key = contextKey(record.id, ctx, args?.id);
  openedTabs.set(key, {
    tabId: tab.id,
    scriptId: record.id,
    callbackId: args?.id,
    ctx,
  });
  return { tabId: tab.id };
}

async function handleTabClose(args, ctx, record) {
  const key = contextKey(record.id, ctx, args?.id);
  const entry = openedTabs.get(key);
  if (!entry) return { ok: true };
  openedTabs.delete(key);
  try {
    await chrome.tabs.remove(entry.tabId);
  } catch { /* aba ja fechada */ }
  return { ok: true };
}

async function handleWindowClose(_args, ctx) {
  if (ctx.tabId != null) await chrome.tabs.remove(ctx.tabId).catch(() => {});
  return { ok: true };
}

async function handleWindowFocus(_args, ctx) {
  if (ctx.tabId == null) return { ok: false };
  const tab = await chrome.tabs.get(ctx.tabId).catch(() => null);
  if (!tab) return { ok: false };
  await chrome.tabs.update(tab.id, { active: true }).catch(() => {});
  if (tab.windowId != null) {
    await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
  }
  return { ok: true };
}

async function handleClipboard(args) {
  const res = await clipboardWrite(String(args?.data ?? ''), args?.info || {});
  if (!res || res.ok === false) throw new Error(res?.error || 'Falha ao copiar para o clipboard');
  return true;
}

function handleMenuRegister(args, ctx, record) {
  const id = String(args?.id || `m${++internalSeq}`);
  const key = menuKey(record.id, ctx);
  let list = menuCommands.get(key);
  if (!list) {
    list = new Map();
    menuCommands.set(key, list);
  }
  const options = args?.options && typeof args.options === 'object' ? args.options : {};
  list.set(id, {
    id,
    scriptId: record.id,
    scriptName: record.meta?.name || record.name || '',
    tabId: ctx.tabId ?? -1,
    frameId: ctx.frameId ?? 0,
    caption: String(args?.caption ?? ''),
    options,
  });
  return { id };
}

function handleMenuUnregister(args, ctx, record) {
  const key = menuKey(record.id, ctx);
  const list = menuCommands.get(key);
  if (list) {
    list.delete(String(args?.id));
    if (!list.size) menuCommands.delete(key);
  }
  return { ok: true };
}

async function handleRequest(message, sender) {
  const method = String(message?.method || '');
  const record = await store.getRecord(String(message?.scriptId || ''));
  if (!record) throw new Error('Script nao encontrado');
  if (!message?.token || message.token !== record.token) throw new Error('Token invalido');
  authorize(record, method);
  const handler = methods.get(method);
  if (!handler) throw new Error(`Metodo nao suportado: ${method}`);
  const ctx = {
    scriptId: record.id,
    record,
    sender,
    tabId: sender.tab?.id ?? null,
    frameId: sender.frameId ?? 0,
    documentId: sender.documentId ?? null,
    pageUrl: sender.url || sender.tab?.url || '',
  };
  return handler(message.args || {}, ctx, record);
}

// --- Listeners ---

if (typeof chrome !== 'undefined' && chrome.runtime?.onUserScriptConnect) {
  chrome.runtime.onUserScriptConnect.addListener((port) => {
    const name = port.name || '';
    if (name.startsWith('sideagent-companion:')) {
      const token = name.slice('sideagent-companion:'.length);
      chrome.storage.local.get('us:companionToken').then((data) => {
        if (!token || !data['us:companionToken'] || data['us:companionToken'] !== token) {
          try { port.disconnect(); } catch { /* ignore */ }
          return;
        }
        values.registerCompanionPort(port, port.sender || {});
        port.onDisconnect.addListener(() => values.unregisterPort(port));
      }).catch(() => {
        try { port.disconnect(); } catch { /* ignore */ }
      });
      return;
    }
    if (name.startsWith('sideagent-us:')) {
      const [, scriptId, token] = name.split(':');
      store.getRecord(scriptId).then((record) => {
        if (!record || record.enabled === false || record.token !== token) {
          try { port.disconnect(); } catch { /* ignore */ }
          return;
        }
        values.registerScriptPort(scriptId, port, port.sender || {});
        port.onDisconnect.addListener(() => values.unregisterPort(port));
      }).catch(() => {
        try { port.disconnect(); } catch { /* ignore */ }
      });
      return;
    }
    try { port.disconnect(); } catch { /* ignore */ }
  });
}

if (typeof chrome !== 'undefined' && chrome.runtime?.onUserScriptMessage) {
  chrome.runtime.onUserScriptMessage.addListener((message, sender, sendResponse) => {
    if (!message || message.type !== 'sideagent:request') return;
    handleRequest(message, sender).then(
      (result) => sendResponse({ ok: true, result }),
      (err) => sendResponse({ ok: false, error: String(err?.message || err) }),
    );
    return true;
  });
}

if (typeof chrome !== 'undefined' && chrome.tabs?.onRemoved) {
  chrome.tabs.onRemoved.addListener((tabId) => {
    for (const [key, entry] of Array.from(openedTabs.entries())) {
      if (entry.tabId !== tabId) continue;
      openedTabs.delete(key);
      values.sendCallback(
        entry.scriptId,
        entry.callbackId,
        'closed',
        {},
        { tabId: entry.ctx.tabId, frameId: entry.ctx.frameId },
      );
    }
    cleanupTab(tabId);
  });
}

// Metodos basicos
registerMethod('values.set', handleValuesSet);
registerMethod('tab.open', handleTabOpen);
registerMethod('tab.close', handleTabClose);
registerMethod('window.close', handleWindowClose);
registerMethod('window.focus', handleWindowFocus);
registerMethod('clipboard', handleClipboard);
registerMethod('menu.register', handleMenuRegister);
registerMethod('menu.unregister', handleMenuUnregister);
registerMethod('log', handleLog);

export function listMenuCommands(tabId) {
  const out = [];
  for (const list of menuCommands.values()) {
    for (const entry of list.values()) {
      if (entry.tabId === tabId) out.push({ ...entry });
    }
  }
  return out;
}

export function invokeMenuCommand(scriptId, tabId, menuId) {
  for (const list of menuCommands.values()) {
    const entry = list.get(String(menuId));
    if (entry && entry.scriptId === scriptId && entry.tabId === tabId) {
      values.sendCallback(scriptId, String(menuId), 'click', { type: 'click' }, {
        tabId: entry.tabId,
        frameId: entry.frameId,
      });
      return true;
    }
  }
  return false;
}

export function getOpenedTabs() {
  return openedTabs;
}

export function getLogs({ tabId = null, scriptId = null, limit = 50 } = {}) {
  const all = [];
  for (const [key, list] of logBuffers.entries()) {
    const [tabKey] = key.split(':');
    if (tabId != null && Number(tabKey) !== Number(tabId)) continue;
    for (const entry of list) {
      if (scriptId && entry.scriptId !== scriptId) continue;
      all.push({ ...entry });
    }
  }
  all.sort((a, b) => a.time - b.time);
  const max = Math.max(1, Math.min(100, Number(limit) || 50));
  return all.slice(-max);
}
