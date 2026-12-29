// GM_xmlhttpRequest: validacao @connect, DNR de sessao, XHR no offscreen, keepAlive.
import { isConnectAllowed } from '../../core/userscript-connect.js';
import { resolveUrl } from '../../core/userscript-update.js';
import { registerMethod, nextInternalId } from './bridge.js';
import { sendCallback } from './values.js';
import { callOffscreen } from './offscreen.js';

const requests = new Map();
let dnrSeq = 100000;
let keepAliveTimer = null;

const FORBIDDEN_HEADER_RE = /^(cookie|origin|referer|user-agent|sec-.*|host|content-length|connection|proxy-.*)$/i;

function ensureKeepAlive() {
  if (keepAliveTimer) return;
  keepAliveTimer = setInterval(async () => {
    if (!requests.size) {
      clearInterval(keepAliveTimer);
      keepAliveTimer = null;
      return;
    }
    try { await chrome.runtime.getPlatformInfo(); } catch { /* ignore */ }
  }, 15000);
}

async function cleanupRequest(rec) {
  requests.delete(rec.internalId);
  if (rec.dnrRuleId != null) {
    try {
      await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [rec.dnrRuleId] });
    } catch { /* ignore */ }
    rec.dnrRuleId = null;
  }
}

async function applyDnrHeaders(xhrUrl, requestHeaders, responseHeaders) {
  if (!requestHeaders.length && !responseHeaders.length) return null;
  if (!chrome.declarativeNetRequest?.updateSessionRules) return null;
  const ruleId = ++dnrSeq;
  try {
    await chrome.declarativeNetRequest.updateSessionRules({
      addRules: [{
        id: ruleId,
        condition: { urlFilter: `|${xhrUrl}|` },
        action: {
          type: 'modifyHeaders',
          requestHeaders,
          ...(responseHeaders.length ? { responseHeaders } : {}),
        },
      }],
    });
    return ruleId;
  } catch (e) {
    console.warn('SideAgent: falha ao aplicar DNR de XHR:', e?.message || e);
    return null;
  }
}

function normalizeBody(data) {
  if (data == null) return null;
  if (typeof data === 'string') return { kind: 'string', value: data };
  if (data && typeof data === 'object' && data.__saKind === 'form') {
    return { kind: 'form', value: Array.isArray(data.entries) ? data.entries : [] };
  }
  if (data && typeof data === 'object' && data.__saKind === 'binary') {
    return { kind: 'binary', value: String(data.base64 || '') };
  }
  return { kind: 'string', value: String(data) };
}

async function handleXhr(args, ctx, record) {
  const details = args?.details && typeof args.details === 'object' ? args.details : {};
  const method = String(details.method || 'GET').toUpperCase();
  const resolved = resolveUrl(details.url, ctx.pageUrl);
  if (!resolved) throw new Error('URL invalida');
  const initialCheck = isConnectAllowed(resolved, record.meta?.connects || [], ctx.pageUrl);
  if (!initialCheck.allowed) throw new Error(initialCheck.reason);

  const cleanUrl = resolved.split('#')[0];
  const internalId = nextInternalId('x');
  const xhrUrl = `${cleanUrl}#${internalId}`;

  const headers = details.headers && typeof details.headers === 'object' ? details.headers : {};
  const xhrHeaders = {};
  const modifyRequest = [];
  const modifyResponse = [];
  for (const [name, value] of Object.entries(headers)) {
    if (value == null) continue;
    if (FORBIDDEN_HEADER_RE.test(name)) {
      const lower = name.toLowerCase();
      modifyRequest.push({
        header: name,
        operation: lower === 'cookie' ? 'append' : 'set',
        value: String(value),
      });
    } else {
      xhrHeaders[name] = String(value);
    }
  }
  if (details.anonymous) {
    modifyRequest.push({ header: 'cookie', operation: 'remove' });
    modifyResponse.push({ header: 'set-cookie', operation: 'remove' });
  }

  const dnrRuleId = await applyDnrHeaders(xhrUrl, modifyRequest, modifyResponse).catch(() => null);

  const callbackId = String(args?.id ?? '');
  const rec = {
    internalId,
    scriptId: record.id,
    callbackId,
    connects: record.meta?.connects || [],
    pageUrl: ctx.pageUrl,
    tabId: ctx.tabId,
    frameId: ctx.frameId,
    dnrRuleId,
    url: cleanUrl,
  };
  requests.set(internalId, rec);
  ensureKeepAlive();

  const responseType = String(details.responseType || 'text').toLowerCase();
  const options = {
    id: internalId,
    method,
    url: xhrUrl,
    headers: xhrHeaders,
    body: normalizeBody(details.data),
    responseType: ['text', 'json', 'arraybuffer', 'blob'].includes(responseType) ? responseType : 'text',
    timeout: Number(details.timeout) > 0 ? Number(details.timeout) : 0,
    user: details.user || '',
    password: details.password || '',
    overrideMimeType: details.overrideMimeType || '',
  };

  try {
    await callOffscreen({ type: 'offscreen.xhr', options });
  } catch (e) {
    await cleanupRequest(rec);
    sendCallback(record.id, callbackId, 'error', { error: String(e?.message || e) }, {
      tabId: ctx.tabId,
      frameId: ctx.frameId,
    });
    sendCallback(record.id, callbackId, 'loadend', { readyState: 0, status: 0 }, {
      tabId: ctx.tabId,
      frameId: ctx.frameId,
    });
    throw e;
  }
  return { started: true };
}

async function handleXhrAbort(args, ctx, record) {
  const callbackId = String(args?.id ?? '');
  for (const rec of requests.values()) {
    if (rec.scriptId !== record.id || rec.callbackId !== callbackId) continue;
    if (rec.tabId !== ctx.tabId || rec.frameId !== ctx.frameId) continue;
    try {
      await callOffscreen({ type: 'offscreen.xhrAbort', id: rec.internalId });
    } catch { /* ignore */ }
    return { ok: true };
  }
  return { ok: false };
}

function handleXhrEvent(msg) {
  const rec = requests.get(msg.id);
  if (!rec) return;
  let event = msg.event;
  let data = msg.data || {};
  if (event === 'load' && data.finalUrl) {
    const finalCheck = isConnectAllowed(data.finalUrl, rec.connects, rec.pageUrl);
    if (!finalCheck.allowed) {
      sendCallback(rec.scriptId, rec.callbackId, 'error', {
        error: `@connect bloqueou URL final: ${finalCheck.reason}`,
      }, { tabId: rec.tabId, frameId: rec.frameId });
      return;
    }
  }
  sendCallback(rec.scriptId, rec.callbackId, event, data, {
    tabId: rec.tabId,
    frameId: rec.frameId,
  });
  if (event === 'loadend') {
    cleanupRequest(rec);
  }
}

if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || msg.target !== 'sideagent-bg' || msg.type !== 'offscreen.xhrEvent') return;
    handleXhrEvent(msg);
  });
}

if (typeof chrome !== 'undefined' && chrome.tabs?.onRemoved) {
  chrome.tabs.onRemoved.addListener((tabId) => {
    for (const rec of Array.from(requests.values())) {
      if (rec.tabId === tabId) cleanupRequest(rec);
    }
  });
}

registerMethod('xhr', handleXhr);
registerMethod('xhrAbort', handleXhrAbort);
