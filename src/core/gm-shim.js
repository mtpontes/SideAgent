// Gerador puro do shim GM_* / GM.* para userscripts (sem chrome/DOM no lado Node).
// O codigo gerado espera globalThis.__sideagentTransport:
//   { send({ scriptId, token, method, args }): Promise<any>, onMessage(handler): void }
// O transporte real (USER_SCRIPT messaging ou companion DOM) e implementado na Etapa 2.

const API_DEFS = [
  ['GM_getValue', 'getValue'],
  ['GM_setValue', 'setValue'],
  ['GM_deleteValue', 'deleteValue'],
  ['GM_listValues', 'listValues'],
  ['GM_getValues', 'getValues'],
  ['GM_setValues', 'setValues'],
  ['GM_deleteValues', 'deleteValues'],
  ['GM_addValueChangeListener', 'addValueChangeListener'],
  ['GM_removeValueChangeListener', 'removeValueChangeListener'],
  ['GM_xmlhttpRequest', 'xmlHttpRequest'],
  ['GM_download', 'download'],
  ['GM_openInTab', 'openInTab'],
  ['GM_setClipboard', 'setClipboard'],
  ['GM_addStyle', 'addStyle'],
  ['GM_addElement', 'addElement'],
  ['GM_registerMenuCommand', 'registerMenuCommand'],
  ['GM_unregisterMenuCommand', 'unregisterMenuCommand'],
  ['GM_notification', 'notification'],
  ['GM_getResourceText', 'getResourceText'],
  ['GM_getResourceURL', 'getResourceUrl'],
  ['GM_log', 'log'],
];

const GRANT_NAME_MAP = new Map();
for (const [canon, dot] of API_DEFS) {
  GRANT_NAME_MAP.set(canon, canon);
  GRANT_NAME_MAP.set(`GM.${dot}`, canon);
  GRANT_NAME_MAP.set(`GM.${canon.slice(3)}`, canon);
}
GRANT_NAME_MAP.set('GM.getResourceURL', 'GM_getResourceURL');
GRANT_NAME_MAP.set('GM.xmlHttpRequest', 'GM_xmlhttpRequest');
GRANT_NAME_MAP.set('GM.info', 'GM_info');
GRANT_NAME_MAP.set('GM_info', 'GM_info');

const DOT_ALIASES = [
  ...API_DEFS.map(([canon, dot]) => [dot, canon]),
  ['getResourceURL', 'GM_getResourceURL'],
  ['xmlHttpRequest', 'GM_xmlhttpRequest'],
];

export function encodeGmValue(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return `n${String(value)}`;
  if (typeof value === 'boolean') return `b${String(value)}`;
  if (typeof value === 'string') return `s${value}`;
  try {
    const json = JSON.stringify(value);
    return json === undefined ? null : `o${json}`;
  } catch {
    return null;
  }
}

export function decodeGmValue(raw) {
  if (raw == null) return undefined;
  const type = raw[0];
  const data = raw.slice(1);
  if (type === 'n') return Number(data);
  if (type === 'b') return data === 'true';
  if (type === 'o') {
    try {
      return JSON.parse(data);
    } catch {
      return undefined;
    }
  }
  return data;
}

export function resolveGrants(grants = []) {
  const list = Array.isArray(grants) ? grants.map((g) => String(g).trim()).filter(Boolean) : [];
  const none = list.includes('none');
  const canonical = new Set();
  const unsupported = [];
  for (const grant of list) {
    if (
      grant === 'none' || grant === 'unsafeWindow' || grant === 'window.close'
      || grant === 'window.focus' || grant === 'window.onurlchange'
      || grant === 'GM_audio' || grant === 'GM.audio'
    ) continue;
    const canon = GRANT_NAME_MAP.get(grant);
    if (canon && canon !== 'GM_info') canonical.add(canon);
    else if (!canon) unsupported.push(grant);
  }
  const apis = none
    ? []
    : API_DEFS.filter(([canon]) => canonical.has(canon)).map(([canon, dot]) => ({ canon, dot }));
  const grantedCanons = new Set(apis.map((a) => a.canon));
  const dotMap = {};
  for (const [dot, canon] of DOT_ALIASES) {
    if (grantedCanons.has(canon)) dotMap[dot] = canon;
  }
  const audio = !none && (list.includes('GM_audio') || list.includes('GM.audio'));
  return {
    none,
    apis,
    dotMap,
    unsafeWindow: !none && list.includes('unsafeWindow'),
    windowClose: !none && list.includes('window.close'),
    windowFocus: !none && list.includes('window.focus'),
    windowOnUrlChange: !none && list.includes('window.onurlchange'),
    audio,
    unsupported,
  };
}

function safeJson(value) {
  return JSON.stringify(value)
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
    .replace(/</g, '\\u003c');
}

function base64FromText(text) {
  if (typeof Buffer !== 'undefined') return Buffer.from(text, 'utf8').toString('base64');
  return btoa(unescape(encodeURIComponent(text)));
}

function normalizeResources(resources) {
  const out = {};
  for (const [name, res] of Object.entries(resources || {})) {
    if (!res) continue;
    if (typeof res === 'string') {
      out[name] = { url: res, mime: 'text/plain', dataBase64: '' };
      continue;
    }
    const dataBase64 = res.dataBase64 != null
      ? String(res.dataBase64)
      : (res.text != null ? base64FromText(String(res.text)) : '');
    out[name] = {
      url: res.url ?? '',
      mime: res.mime ?? 'text/plain',
      dataBase64,
    };
  }
  return out;
}

function buildGmInfo(meta, options, grants, world) {
  const m = meta || {};
  const resources = Object.entries(m.resources || {}).map(([name, url]) => ({ name, url }));
  const script = {
    name: m.name ?? '',
    namespace: m.namespace ?? '',
    version: m.version ?? '',
    description: m.description ?? '',
    author: m.author ?? null,
    grant: [...(m.grants || [])],
    matches: [...(m.matches || [])],
    includes: [...(m.includes || [])],
    excludes: [...(m.excludes || [])],
    excludeMatches: [...(m.excludeMatches || [])],
    connects: [...(m.connects || [])],
    requires: [...(m.requires || [])],
    resources,
    'run-at': m.runAt ?? 'document-idle',
    runAt: m.runAt ?? 'document-idle',
    options: { ...(m.options || {}) },
    name_i18n: m.i18n?.name ?? null,
    description_i18n: m.i18n?.description ?? null,
  };
  const sandboxMode = options.sandboxMode
    ?? (world === 'MAIN' || grants.none ? 'raw' : (m.sandbox === 'DOM' ? 'dom' : 'js'));
  return {
    scriptHandler: 'SideAgent',
    version: options.extensionVersion ?? '0.0.0',
    scriptMetaStr: options.metaStr ?? '',
    scriptWillUpdate: options.scriptWillUpdate ?? Boolean(m.version),
    isIncognito: Boolean(options.isIncognito),
    downloadMode: options.downloadMode ?? 'browser',
    sandboxMode,
    script,
  };
}

const SHIM_BODY = `(() => {
  const __G = typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this);
  const __CFG = __CFG_JSON__;
  const __ONURLCHANGE = __ON_URLCHANGE__;
  const __AUDIO = __AUDIO_ENABLED__;
  let __transport = __G.__sideagentTransport || null;
  if (!__transport && typeof __G.__sideagentTransportFactory === 'function') {
    try {
      __transport = __G.__sideagentTransportFactory({
        scriptId: __CFG.scriptId,
        token: __CFG.token,
        world: __CFG.world,
        meta: __CFG.gmInfo.script,
      });
    } catch (e) {
      __transport = null;
    }
  }
  const __values = Object.create(null);
  for (const key of Object.keys(__CFG.values || {})) {
    const raw = __CFG.values[key];
    if (raw != null) __values[key] = raw;
  }
  const __listeners = new Map();
  const __callbacks = new Map();
  let __seq = 1;

  function __send(method, args) {
    if (!__transport || typeof __transport.send !== 'function') {
      return Promise.reject(new Error('SideAgent: transporte indisponivel (' + method + ')'));
    }
    try {
      return Promise.resolve(__transport.send({
        scriptId: __CFG.scriptId,
        token: __CFG.token,
        method,
        args,
      }));
    } catch (e) {
      return Promise.reject(e);
    }
  }

  function __encodeValue(value) {
    if (value === null || value === undefined) return null;
    if (typeof value === 'number') return 'n' + String(value);
    if (typeof value === 'boolean') return 'b' + String(value);
    if (typeof value === 'string') return 's' + value;
    try {
      const json = JSON.stringify(value);
      return json === undefined ? null : 'o' + json;
    } catch (e) {
      return null;
    }
  }

  function __decodeValue(raw) {
    if (raw == null) return undefined;
    const type = raw[0];
    const data = raw.slice(1);
    if (type === 'n') return Number(data);
    if (type === 'b') return data === 'true';
    if (type === 'o') {
      try { return JSON.parse(data); } catch (e) { return undefined; }
    }
    return data;
  }

  function __notify(key, oldRaw, newRaw, remote) {
    if (oldRaw === newRaw) return;
    const hooks = __listeners.get(key);
    if (!hooks || !hooks.size) return;
    const oldVal = oldRaw == null ? undefined : __decodeValue(oldRaw);
    const newVal = newRaw == null ? undefined : __decodeValue(newRaw);
    for (const fn of Array.from(hooks.values())) {
      try { fn(key, oldVal, newVal, Boolean(remote)); } catch (e) { try { console.error(e); } catch (_) {} }
    }
  }

  function __setRaw(key, raw) {
    const k = String(key);
    const oldRaw = __values[k] ?? null;
    const newRaw = raw == null ? null : raw;
    if (newRaw == null) delete __values[k];
    else __values[k] = newRaw;
    if (oldRaw !== newRaw) __notify(k, oldRaw, newRaw, false);
    return oldRaw !== newRaw;
  }

  function __storageSet(key, value) {
    const k = String(key);
    const raw = __encodeValue(value);
    if (!__setRaw(k, raw)) return Promise.resolve();
    return __send('values.set', { key: k, value: raw }).then(() => undefined);
  }

  function __storageDelete(key) {
    const k = String(key);
    if (!__setRaw(k, null)) return Promise.resolve();
    return __send('values.set', { key: k, value: null }).then(() => undefined);
  }

  function __storageSetMany(obj) {
    if (!obj || typeof obj !== 'object') return Promise.resolve();
    const jobs = [];
    for (const key of Object.keys(obj)) jobs.push(__storageSet(key, obj[key]));
    return Promise.all(jobs).then(() => undefined);
  }

  function __storageDeleteMany(keys) {
    if (!Array.isArray(keys)) return Promise.resolve();
    const jobs = [];
    for (const key of keys) jobs.push(__storageDelete(key));
    return Promise.all(jobs).then(() => undefined);
  }

  function __getValues(what) {
    const res = {};
    if (Array.isArray(what)) {
      for (const key of what) {
        if (__values[key] != null) res[key] = __decodeValue(__values[key]);
      }
      return res;
    }
    if (what && typeof what === 'object') {
      for (const key of Object.keys(what)) {
        res[key] = __values[key] != null ? __decodeValue(__values[key]) : what[key];
      }
    }
    return res;
  }

  function __addValueChangeListener(key, callback) {
    const k = String(key);
    const id = 'v' + (__seq++);
    let hooks = __listeners.get(k);
    if (!hooks) {
      hooks = new Map();
      __listeners.set(k, hooks);
    }
    hooks.set(id, callback);
    return id;
  }

  function __removeValueChangeListener(id) {
    for (const hooks of __listeners.values()) hooks.delete(id);
  }

  function __onTransportMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'values' && msg.values && typeof msg.values === 'object') {
      for (const key of Object.keys(msg.values)) {
        const raw = msg.values[key];
        const oldRaw = __values[key] ?? null;
        const newRaw = raw == null ? null : raw;
        if (oldRaw === newRaw) continue;
        if (newRaw == null) delete __values[key];
        else __values[key] = newRaw;
        __notify(key, oldRaw, newRaw, true);
      }
      return;
    }
    if (msg.type === 'callback' && msg.id != null) {
      const entry = __callbacks.get(msg.id);
      if (entry && typeof entry.onEvent === 'function') {
        try { entry.onEvent(msg.event, msg.data); } catch (e) { try { console.error(e); } catch (_) {} }
      }
      return;
    }
    if (msg.type === 'urlchange') {
      if (!__ONURLCHANGE) return;
      const info = msg.data && typeof msg.data === 'object' ? msg.data : {};
      try {
        const wnd = __G.window || __G;
        const hasCustom = typeof __G.CustomEvent === 'function';
        let ev;
        if (hasCustom) {
          ev = new __G.CustomEvent('urlchange', { detail: info });
          try { Object.defineProperty(ev, 'oldURL', { value: info.oldURL }); } catch (e) {}
          try { Object.defineProperty(ev, 'newURL', { value: info.newURL }); } catch (e) {}
          if (typeof wnd.dispatchEvent === 'function') wnd.dispatchEvent(ev);
        } else {
          ev = { type: 'urlchange', detail: info, oldURL: info.oldURL, newURL: info.newURL };
        }
        if (typeof wnd.onurlchange === 'function') {
          try { wnd.onurlchange(ev); } catch (e) {}
        }
      } catch (e) {}
      return;
    }
  }

  if (__ONURLCHANGE) {
    try {
      const wnd = __G.window || __G;
      if (wnd && typeof wnd === 'object') wnd.onurlchange = null;
    } catch (e) {}
  }

  try {
    if (__transport && typeof __transport.onMessage === 'function') {
      __transport.onMessage(__onTransportMessage);
    }
  } catch (e) {}

  function __decodeXhrBinary(data, responseType) {
    if (!data || !data.response || typeof data.response !== 'object' || data.response.__sideagentBinary !== true) return data;
    try {
      const b64 = data.response.data || '';
      let bin;
      if (typeof __G.atob === 'function') bin = __G.atob(b64);
      else if (typeof atob === 'function') bin = atob(b64);
      else return data;
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      const type = String(responseType || 'text').toLowerCase();
      let response = bin;
      if (type === 'arraybuffer') response = bytes.buffer;
      else if (type === 'blob' && typeof __G.Blob === 'function') {
        response = new __G.Blob([bytes], { type: data.response.mime || '' });
      }
      return { ...data, response };
    } catch (e) {
      return data;
    }
  }

  function __xhr(details) {
    const opts = {};
    const events = {};
    const source = details && typeof details === 'object' ? details : {};
    let formContentType = null;
    for (const key of Object.keys(source)) {
      const value = source[key];
      if (key === 'data') {
        const d = value;
        if (d == null) continue;
        if (typeof d === 'string') opts.data = d;
        else if (typeof URLSearchParams !== 'undefined' && d instanceof URLSearchParams) {
          opts.data = d.toString();
          formContentType = 'application/x-www-form-urlencoded;charset=UTF-8';
        } else if (typeof FormData !== 'undefined' && d instanceof FormData) {
          const entries = [];
          for (const pair of d.entries()) {
            if (typeof pair[1] === 'string') entries.push([pair[0], pair[1]]);
          }
          opts.data = { __saKind: 'form', entries };
        } else if (typeof ArrayBuffer !== 'undefined' && (d instanceof ArrayBuffer || ArrayBuffer.isView(d))) {
          const bytes = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
          let bin = '';
          for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
          let b64 = '';
          if (typeof __G.btoa === 'function') b64 = __G.btoa(bin);
          else if (typeof btoa === 'function') b64 = btoa(bin);
          opts.data = { __saKind: 'binary', base64: b64 };
        } else {
          opts.data = String(d);
        }
        continue;
      }
      if (key.startsWith('on') && typeof value === 'function') events[key] = value;
      else if (key !== 'context' && typeof value !== 'function') opts[key] = value;
    }
    if (formContentType) {
      const headers = opts.headers && typeof opts.headers === 'object' ? { ...opts.headers } : {};
      const hasCt = Object.keys(headers).some((k) => k.toLowerCase() === 'content-type');
      if (!hasCt) headers['Content-Type'] = formContentType;
      opts.headers = headers;
    }
    const id = 'x' + (__seq++);
    __callbacks.set(id, {
      onEvent(event, data) {
        const payload = event === 'load' || event === 'loadend' || event === 'readystatechange'
          ? __decodeXhrBinary(data, opts.responseType)
          : data;
        const fn = events[event] || events['on' + event];
        if (typeof fn === 'function') {
          try { fn(payload); } catch (e) { try { console.error(e); } catch (_) {} }
        }
        if (event === 'loadend') __callbacks.delete(id);
      },
    });
    __send('xhr', { id, details: opts, eventNames: Object.keys(events) }).catch((err) => {
      if (!__callbacks.has(id)) return;
      __callbacks.delete(id);
      if (typeof events.onerror === 'function') {
        try { events.onerror({ error: String(err && err.message || err) }); } catch (e) {}
      }
    });
    return { abort() { __send('xhrAbort', { id }).catch(() => {}); } };
  }

  function __download(detailsOrUrl, name) {
    const details = typeof detailsOrUrl === 'string'
      ? { url: detailsOrUrl, name }
      : { ...(detailsOrUrl || {}) };
    const events = {};
    for (const key of Object.keys(details)) {
      if (key.startsWith('on') && typeof details[key] === 'function') {
        events[key] = details[key];
        delete details[key];
      }
    }
    const id = 'd' + (__seq++);
    __callbacks.set(id, {
      onEvent(event, data) {
        const fn = events[event] || events['on' + event];
        if (typeof fn === 'function') {
          try { fn(data); } catch (e) { try { console.error(e); } catch (_) {} }
        }
        if (event === 'load' || event === 'error' || event === 'timeout' || event === 'abort' || event === 'loadend') {
          __callbacks.delete(id);
        }
      },
    });
    __send('download', { id, details, eventNames: Object.keys(events) }).catch((err) => {
      if (!__callbacks.has(id)) return;
      __callbacks.delete(id);
      if (typeof events.onerror === 'function') {
        try { events.onerror({ error: String(err && err.message || err) }); } catch (e) {}
      }
    });
    return { abort() { __send('downloadAbort', { id }).catch(() => {}); } };
  }

  function __openInTab(url, options) {
    const id = 't' + (__seq++);
    const opts = typeof options === 'boolean' ? { active: !options } : { ...(options || {}) };
    const obj = {
      closed: false,
      onclose: null,
      close() {
        if (obj.closed) return;
        __send('tab.close', { id }).catch(() => {});
      },
    };
    __callbacks.set(id, {
      onEvent(event) {
        if (event === 'closed' || event === 'tabClosed') {
          obj.closed = true;
          __callbacks.delete(id);
          if (typeof obj.onclose === 'function') {
            try { obj.onclose(); } catch (e) {}
          }
        }
      },
    });
    __send('tab.open', { id, url: String(url), options: opts }).then((res) => {
      if (res && res.tabId != null) obj.tabId = res.tabId;
    }).catch((err) => {
      __callbacks.delete(id);
      try { console.error('SideAgent GM_openInTab:', err); } catch (e) {}
    });
    return obj;
  }

  function __clipboardWrite(data, info) {
    const infoObj = typeof info === 'string'
      ? { type: info }
      : (info && typeof info === 'object' ? { ...info } : { type: 'text' });
    return __send('clipboard', { data: String(data), info: infoObj }).then(() => undefined);
  }

  function __addElement(parentOrTag, tagOrAttrs, maybeAttrs) {
    try {
      const doc = __G.document;
      if (!doc || typeof doc.createElement !== 'function') return null;
      let parent = null;
      let tag;
      let attrs;
      if (typeof parentOrTag === 'string') {
        tag = parentOrTag;
        attrs = tagOrAttrs || {};
      } else {
        parent = parentOrTag;
        tag = tagOrAttrs;
        attrs = maybeAttrs || {};
      }
      if (typeof tag !== 'string' || !tag) return null;
      const el = doc.createElement(tag);
      for (const key of Object.keys(attrs || {})) {
        const value = attrs[key];
        if (key === 'textContent') el.textContent = String(value);
        else if (typeof el.setAttribute === 'function') el.setAttribute(key, String(value));
      }
      if (!parent) {
        const special = ['script', 'link', 'style', 'meta'].includes(tag.toLowerCase());
        parent = (special ? doc.head : (doc.body || doc.head)) || doc.documentElement || null;
      }
      if (parent && typeof parent.appendChild === 'function') parent.appendChild(el);
      return el;
    } catch (e) {
      return null;
    }
  }

  function __addStyle(css) {
    return __addElement('style', { textContent: String(css), id: 'sideagent-style-' + (__seq++) });
  }

  function __getResourceText(name) {
    const res = __CFG.resources && __CFG.resources[name];
    if (!res) return undefined;
    if (!res.dataBase64) return '';
    try {
      let bin;
      if (typeof __G.atob === 'function') bin = __G.atob(res.dataBase64);
      else if (typeof atob === 'function') bin = atob(res.dataBase64);
      else return '';
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      const Decoder = __G.TextDecoder || (typeof TextDecoder !== 'undefined' ? TextDecoder : null);
      return Decoder ? new Decoder().decode(bytes) : bin;
    } catch (e) {
      return '';
    }
  }

  function __getResourceUrl(name) {
    const res = __CFG.resources && __CFG.resources[name];
    if (!res) return undefined;
    return 'data:' + (res.mime || 'text/plain') + ';base64,' + (res.dataBase64 || '');
  }

  const __menuCommands = new Map();

  function __registerMenuCommand(name, callback, optionsOrAccessKey) {
    const caption = String(name ?? '');
    if (!caption) throw new Error('SideAgent: caption de menu obrigatoria');
    let options = {};
    if (typeof optionsOrAccessKey === 'string') options = { accessKey: optionsOrAccessKey };
    else if (optionsOrAccessKey && typeof optionsOrAccessKey === 'object') options = { ...optionsOrAccessKey };
    let id = options.id != null && __menuCommands.has(String(options.id))
      ? String(options.id)
      : 'm' + (__seq++);
    __menuCommands.set(id, { caption, callback });
    __callbacks.set(id, {
      onEvent(event, data) {
        if (typeof callback === 'function') {
          try { callback(data); } catch (e) { try { console.error(e); } catch (_) {} }
        }
      },
    });
    const serializable = {};
    for (const key of Object.keys(options)) {
      if (typeof options[key] !== 'function') serializable[key] = options[key];
    }
    __send('menu.register', { id, caption, options: serializable }).catch((err) => {
      try { console.error('SideAgent GM_registerMenuCommand:', err); } catch (e) {}
    });
    return id;
  }

  function __unregisterMenuCommand(idOrCaption) {
    let id = idOrCaption != null && __menuCommands.has(String(idOrCaption))
      ? String(idOrCaption)
      : null;
    if (id == null) {
      for (const [key, entry] of __menuCommands.entries()) {
        if (entry.caption === idOrCaption) { id = key; break; }
      }
    }
    if (id != null) {
      __menuCommands.delete(id);
      __callbacks.delete(id);
    }
    __send('menu.unregister', { id: id ?? idOrCaption }).catch(() => {});
  }

  function __notificationInternal(first, second, third, fourth, withPromise) {
    let details;
    const events = {};
    if (typeof first === 'string') {
      details = { text: first, title: second, image: third };
      if (typeof fourth === 'function') events.onclick = fourth;
    } else {
      details = { ...(first || {}) };
      if (typeof details.onclick === 'function') { events.onclick = details.onclick; delete details.onclick; }
      if (typeof details.ondone === 'function') { events.ondone = details.ondone; delete details.ondone; }
      if (typeof second === 'function') events.ondone = second;
    }
    let resolvePromise;
    const promise = withPromise ? new Promise((resolve) => { resolvePromise = resolve; }) : null;
    const id = 'n' + (__seq++);
    let settled = false;
    __callbacks.set(id, {
      onEvent(event, data) {
        if (event === 'click') {
          if (typeof events.onclick === 'function') {
            try { events.onclick(data); } catch (e) { try { console.error(e); } catch (_) {} }
          }
          if (!settled) {
            settled = true;
            if (resolvePromise) resolvePromise(true);
          }
        } else if (event === 'close' || event === 'done') {
          if (!settled) {
            settled = true;
            if (resolvePromise) resolvePromise(false);
          }
          if (typeof events.ondone === 'function') {
            try { events.ondone(data); } catch (e) {}
          }
          __callbacks.delete(id);
        }
      },
    });
    const eventNames = Object.keys(events).filter((key) => typeof events[key] === 'function');
    __send('notification', { id, details, eventNames }).catch((err) => {
      if (!settled) {
        settled = true;
        if (resolvePromise) resolvePromise(false);
      }
      __callbacks.delete(id);
      try { console.error('SideAgent GM_notification:', err); } catch (e) {}
    });
    return promise;
  }

  const __dotApi = {
    getValue(...args) { return Promise.resolve(__getValue(...args)); },
    setValue(key, value) { return __storageSet(key, value); },
    deleteValue(key) { return __storageDelete(key); },
    listValues() { return Promise.resolve(__listValues()); },
    getValues(what) { return Promise.resolve(__getValues(what)); },
    setValues(obj) { return __storageSetMany(obj); },
    deleteValues(keys) { return __storageDeleteMany(keys); },
    addValueChangeListener(key, cb) { return Promise.resolve(__addValueChangeListener(key, cb)); },
    removeValueChangeListener(id) { __removeValueChangeListener(id); return Promise.resolve(); },
    xmlHttpRequest(details) { return __xhr(details); },
    download(details, name) { return __download(details, name); },
    openInTab(url, options) { return __openInTab(url, options); },
    setClipboard(data, info) { return __clipboardWrite(data, info); },
    addStyle(css) { return Promise.resolve(__addStyle(css)); },
    addElement(...args) { return Promise.resolve(__addElement(...args)); },
    registerMenuCommand(...args) { return Promise.resolve(__registerMenuCommand(...args)); },
    unregisterMenuCommand(...args) { __unregisterMenuCommand(...args); return Promise.resolve(); },
    notification(...args) { return __notificationInternal(args[0], args[1], args[2], args[3], true); },
    getResourceText(name) { return Promise.resolve(__getResourceText(name)); },
    getResourceUrl(name) { return Promise.resolve(__getResourceUrl(name)); },
    getResourceURL(name) { return Promise.resolve(__getResourceUrl(name)); },
    log(...args) { __log(...args); return Promise.resolve(); },
  };

  function __getValue(key, defaultValue) {
    const raw = __values[String(key)];
    return raw == null ? defaultValue : __decodeValue(raw);
  }

  function __listValues() {
    return Object.keys(__values);
  }

  function __log(...args) {
    try {
      if (__G.console && typeof __G.console.log === 'function') __G.console.log(...args);
    } catch (e) {}
    try {
      if (__transport && typeof __transport.send === 'function') {
        const serialized = args.map((value) => {
          if (typeof value === 'string') return value;
          if (value instanceof Error) return String(value.message || value);
          try {
            const json = JSON.stringify(value);
            return json === undefined ? String(value) : json;
          } catch (e) {
            return String(value);
          }
        });
        const p = __send('log', { args: serialized });
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    } catch (e) {}
  }

  const __api = {
    GM_getValue: __getValue,
    GM_setValue(key, value) {
      __storageSet(key, value).catch((err) => {
        try { console.error('SideAgent GM_setValue:', err); } catch (e) {}
      });
    },
    GM_deleteValue(key) {
      __storageDelete(key).catch((err) => {
        try { console.error('SideAgent GM_deleteValue:', err); } catch (e) {}
      });
    },
    GM_listValues: __listValues,
    GM_getValues: __getValues,
    GM_setValues(obj) {
      __storageSetMany(obj).catch((err) => {
        try { console.error('SideAgent GM_setValues:', err); } catch (e) {}
      });
    },
    GM_deleteValues(keys) {
      __storageDeleteMany(keys).catch((err) => {
        try { console.error('SideAgent GM_deleteValues:', err); } catch (e) {}
      });
    },
    GM_addValueChangeListener: __addValueChangeListener,
    GM_removeValueChangeListener: __removeValueChangeListener,
    GM_xmlhttpRequest: __xhr,
    GM_download: __download,
    GM_openInTab: __openInTab,
    GM_setClipboard(data, info, callback) {
      const p = __clipboardWrite(data, info);
      if (typeof callback === 'function') {
        p.then(() => callback(), (err) => callback(err));
      } else {
        p.catch((err) => { try { console.error('SideAgent GM_setClipboard:', err); } catch (e) {} });
      }
    },
    GM_addStyle: __addStyle,
    GM_addElement: __addElement,
    GM_registerMenuCommand: __registerMenuCommand,
    GM_unregisterMenuCommand: __unregisterMenuCommand,
    GM_notification(first, second, third, fourth) {
      __notificationInternal(first, second, third, fourth, false);
    },
    GM_getResourceText: __getResourceText,
    GM_getResourceURL: __getResourceUrl,
    GM_log: __log,
  };

  const __granted = new Set(__GRANTED_JSON__);
  const __dotMap = __DOT_MAP_JSON__;
  const __GM = { info: __CFG.gmInfo };
  __GM.GM_info = __CFG.gmInfo;
  for (const dot of Object.keys(__dotMap)) {
    if (__granted.has(__dotMap[dot])) __GM[dot] = __dotApi[dot];
  }
  const __apiOut = {};
  for (const canon of Object.keys(__api)) {
    if (__granted.has(canon)) __apiOut[canon] = __api[canon];
  }

  if (__WINDOW_CLOSE__) {
    try {
      const wnd = __G.window || __G;
      if (wnd && typeof wnd === 'object') wnd.close = () => { __send('window.close', {}).catch(() => {}); };
    } catch (e) {}
  }
  if (__WINDOW_FOCUS__) {
    try {
      const wnd = __G.window || __G;
      if (wnd && typeof wnd === 'object') wnd.focus = () => { __send('window.focus', {}).catch(() => {}); };
    } catch (e) {}
  }

  const __audioListeners = new Map();
  let __audioSeq = 0;

  function __audioSetMute(details, callback) {
    const p = __send('audio.setMute', { details: details || {} });
    if (typeof callback === 'function') {
      p.then(() => callback(undefined), (err) => callback(String(err && err.message || err)));
    } else {
      p.catch(() => {});
    }
  }

  function __audioSetMutePromise(details) {
    return __send('audio.setMute', { details: details || {} }).then(() => undefined);
  }

  function __audioGetState(callback) {
    const p = __send('audio.getState', {});
    if (typeof callback === 'function') {
      p.then((info) => callback(info), () => callback(undefined));
    } else {
      p.catch(() => {});
    }
  }

  function __audioGetStatePromise() {
    return __send('audio.getState', {});
  }

  function __audioAdd(listener, callback, promiseStyle) {
    if (typeof listener !== 'function') {
      const err = new Error('GM_audio.addStateChangeListener requer funcao');
      if (typeof callback === 'function') callback(String(err.message));
      if (promiseStyle) return Promise.reject(err);
      return undefined;
    }
    const id = 'au' + (++__audioSeq);
    __audioListeners.set(listener, id);
    __callbacks.set(id, {
      onEvent(event, data) {
        if (event !== 'audio') return;
        try { listener(data); } catch (e) { try { console.error(e); } catch (_) {} }
      },
    });
    const cleanupOnError = () => {
      __audioListeners.delete(listener);
      __callbacks.delete(id);
    };
    const p = __send('audio.addListener', { id });
    if (typeof callback === 'function') {
      p.then(() => callback(undefined), (err) => {
        cleanupOnError();
        callback(String(err && err.message || err));
      });
      return undefined;
    }
    if (promiseStyle) {
      return p.then(() => undefined, (err) => {
        cleanupOnError();
        throw err;
      });
    }
    p.catch(cleanupOnError);
    return undefined;
  }

  function __audioRemove(listener, callback, promiseStyle) {
    const id = __audioListeners.get(listener);
    if (id != null) {
      __audioListeners.delete(listener);
      __callbacks.delete(id);
    }
    const p = __send('audio.removeListener', { id: id ?? null });
    if (typeof callback === 'function') {
      p.then(() => callback(undefined), (err) => callback(String(err && err.message || err)));
      return undefined;
    }
    if (promiseStyle) return p.then(() => undefined);
    p.catch(() => {});
    return undefined;
  }

  const __audioCallbackApi = {
    setMute(details, callback) { __audioSetMute(details, callback); },
    getState(callback) { __audioGetState(callback); },
    addStateChangeListener(listener, callback) { return __audioAdd(listener, callback, false); },
    removeStateChangeListener(listener, callback) { return __audioRemove(listener, callback, false); },
  };

  const __audioPromiseApi = {
    setMute(details) { return __audioSetMutePromise(details); },
    getState() { return __audioGetStatePromise(); },
    addStateChangeListener(listener) { return __audioAdd(listener, null, true); },
    removeStateChangeListener(listener) { return __audioRemove(listener, null, true); },
  };

  if (__AUDIO) __GM.audio = __audioPromiseApi;

  return {
    GM: __GM,
    GM_info: __CFG.gmInfo,
    api: __apiOut,
    unsafeWindow: __G,
    audio: __audioCallbackApi,
    audioPromise: __audioPromiseApi,
  };
})()`;

function buildConfig(options, grants, resources) {
  const meta = options.meta || {};
  const values = {};
  for (const [key, value] of Object.entries(options.values || {})) {
    const raw = encodeGmValue(value);
    if (raw != null) values[key] = raw;
  }
  return {
    scriptId: String(options.scriptId ?? ''),
    token: String(options.token ?? ''),
    world: String(options.world ?? 'MAIN'),
    values,
    resources,
    gmInfo: buildGmInfo(meta, options, grants, options.world ?? 'MAIN'),
  };
}

export function generateShim(options = {}) {
  const grants = options._grants || resolveGrants(options.meta?.grants ?? options.grants ?? []);
  const resources = normalizeResources(options.resources);
  const config = buildConfig(options, grants, resources);
  const body = SHIM_BODY
    .replace('__GRANTED_JSON__', safeJson(grants.apis.map((a) => a.canon)))
    .replace('__DOT_MAP_JSON__', safeJson(grants.dotMap))
    .replace('__WINDOW_CLOSE__', String(Boolean(grants.windowClose)))
    .replace('__WINDOW_FOCUS__', String(Boolean(grants.windowFocus)))
    .replace('__ON_URLCHANGE__', String(Boolean(grants.windowOnUrlChange)))
    .replace('__AUDIO_ENABLED__', String(Boolean(grants.audio)))
    .replace('__CFG_JSON__', safeJson(config));
  return body;
}

function isUnsafeConcat(code) {
  const stripped = String(code ?? '').replace(/^(?:\s+|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*/, '');
  return /^[-+[(]/.test(stripped);
}

export function concatRequires(requires = [], userCode = '') {
  let out = '';
  let hasPrev = false;
  for (const raw of requires || []) {
    const source = String(raw ?? '');
    if (!source.trim()) continue;
    if (hasPrev && isUnsafeConcat(source)) out += ';';
    if (out && !out.endsWith('\n')) out += '\n';
    out += source;
    if (!source.endsWith('\n')) out += '\n';
    hasPrev = true;
  }
  const code = String(userCode ?? '');
  if (hasPrev && isUnsafeConcat(code)) out += ';';
  out += code;
  if (!out.endsWith('\n')) out += '\n';
  return out;
}

export function buildScriptBundle(options = {}) {
  const meta = options.meta || {};
  const grants = resolveGrants(meta.grants ?? options.grants ?? []);
  const shimExpr = generateShim({ ...options, meta, _grants: grants });
  const aliasLines = grants.apis
    .map(({ canon }) => `  const ${canon} = __sideagentShim.api.${canon};`)
    .join('\n');
  const unsafeLine = grants.unsafeWindow
    ? '  const unsafeWindow = __sideagentShim.unsafeWindow;'
    : '';
  const audioLine = grants.audio
    ? '  const GM_audio = __sideagentShim.audio;'
    : '';
  const matchLine = options.matchCheck
    ? `  if (!globalThis.__sideagentMatchTest || !globalThis.__sideagentMatchTest(location.href, ${safeJson(options.matchCheck)})) return;\n`
    : '';
  const body = concatRequires(options.requires || [], options.userCode || '');
  return `(function () {
  const __sideagentShim = ${shimExpr};
  const GM = __sideagentShim.GM;
  const GM_info = __sideagentShim.GM_info;
${aliasLines}
${unsafeLine}
${audioLine}
${matchLine}${body}
}).call(typeof globalThis !== 'undefined' ? globalThis : this);
`;
}
