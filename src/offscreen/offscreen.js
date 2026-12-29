// Offscreen document: executa XHR do GM_xmlhttpRequest e escrita de clipboard.
(() => {
  const xhrs = new Map();

  function bytesToBase64(bytes) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function base64ToBytes(b64) {
    const bin = atob(String(b64 || ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function sendEvent(id, event, data) {
    try {
      chrome.runtime.sendMessage({
        target: 'sideagent-bg',
        type: 'offscreen.xhrEvent',
        id,
        event,
        data,
      }).catch(() => {});
    } catch { /* ignore */ }
  }

  function serializeResponse(xhr, requestedType, mime) {
    try {
      if (requestedType === 'arraybuffer' || requestedType === 'blob') {
        const buf = xhr.response;
        const bytes = buf instanceof ArrayBuffer ? new Uint8Array(buf) : new Uint8Array(0);
        return { __sideagentBinary: true, mime, data: bytesToBase64(bytes) };
      }
      if (requestedType === 'json') return xhr.response;
      return xhr.responseText ?? xhr.response ?? '';
    } catch {
      return null;
    }
  }

  function eventData(xhr, requestedType, evt) {
    const mime = xhr.getResponseHeader('Content-Type') || '';
    const data = {
      readyState: xhr.readyState,
      status: xhr.status,
      statusText: xhr.statusText,
      finalUrl: xhr.responseURL || '',
      responseHeaders: xhr.getAllResponseHeaders(),
      lengthComputable: evt ? Boolean(evt.lengthComputable) : false,
      loaded: evt ? evt.loaded : 0,
      total: evt ? evt.total : 0,
    };
    if (xhr.readyState === 4) {
      const response = serializeResponse(xhr, requestedType, mime);
      data.response = response;
      if (requestedType === 'text' || !requestedType) data.responseText = response;
    }
    return data;
  }

  function startXhr(opts) {
    const id = opts.id;
    const requestedType = String(opts.responseType || 'text').toLowerCase();
    const xhr = new XMLHttpRequest();
    xhrs.set(id, xhr);
    try {
      xhr.open(opts.method || 'GET', opts.url, true, opts.user || '', opts.password || '');
    } catch (e) {
      xhrs.delete(id);
      sendEvent(id, 'error', { error: String(e.message || e) });
      sendEvent(id, 'loadend', { readyState: 0, status: 0 });
      return;
    }
    if (requestedType === 'arraybuffer' || requestedType === 'blob') xhr.responseType = 'arraybuffer';
    else if (requestedType === 'json') xhr.responseType = 'json';
    else xhr.responseType = 'text';
    if (opts.timeout > 0) xhr.timeout = opts.timeout;
    if (opts.overrideMimeType) {
      try { xhr.overrideMimeType(opts.overrideMimeType); } catch { /* ignore */ }
    }
    for (const [name, value] of Object.entries(opts.headers || {})) {
      try { xhr.setRequestHeader(name, String(value)); } catch { /* header proibido tratado via DNR */ }
    }
    xhr.onprogress = (evt) => sendEvent(id, 'progress', eventData(xhr, requestedType, evt));
    xhr.onreadystatechange = () => {
      if (xhr.readyState === 4) sendEvent(id, 'readystatechange', eventData(xhr, requestedType));
    };
    xhr.onload = (evt) => sendEvent(id, 'load', eventData(xhr, requestedType, evt));
    xhr.onerror = () => sendEvent(id, 'error', { error: 'Erro de rede' });
    xhr.ontimeout = () => sendEvent(id, 'timeout', { error: 'Timeout' });
    xhr.onabort = () => sendEvent(id, 'abort', { error: 'Abortado' });
    xhr.onloadend = () => {
      sendEvent(id, 'loadend', { readyState: xhr.readyState, status: xhr.status });
      xhrs.delete(id);
    };

    let body = null;
    const payload = opts.body;
    if (payload && payload.kind === 'string') body = payload.value;
    else if (payload && payload.kind === 'urlencoded') body = payload.value;
    else if (payload && payload.kind === 'form') {
      body = new FormData();
      for (const pair of payload.value || []) {
        if (Array.isArray(pair) && pair.length >= 2) {
          body.append(String(pair[0]), String(pair[1]));
        }
      }
    } else if (payload && payload.kind === 'binary') {
      body = base64ToBytes(payload.value);
    }
    try {
      xhr.send(body);
    } catch (e) {
      xhrs.delete(id);
      sendEvent(id, 'error', { error: String(e.message || e) });
      sendEvent(id, 'loadend', { readyState: 0, status: 0 });
    }
  }

  async function writeClipboard(data, info) {
    const mime = info?.mimetype || (info?.type === 'html' ? 'text/html' : 'text/plain');
    try {
      if (mime === 'text/plain' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(String(data));
        return true;
      }
      if (navigator.clipboard?.write && typeof ClipboardItem === 'function') {
        await navigator.clipboard.write([
          new ClipboardItem({ [mime]: new Blob([String(data)], { type: mime }) }),
        ]);
        return true;
      }
    } catch { /* fallback abaixo */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = String(data);
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || msg.target !== 'sideagent-offscreen') return;
    if (msg.type === 'offscreen.xhr') {
      startXhr(msg.options || {});
      sendResponse({ ok: true });
      return;
    }
    if (msg.type === 'offscreen.xhrAbort') {
      const xhr = xhrs.get(msg.id);
      if (xhr) {
        try { xhr.abort(); } catch { /* ignore */ }
      }
      sendResponse({ ok: true });
      return;
    }
    if (msg.type === 'offscreen.clipboard') {
      writeClipboard(msg.data, msg.info).then(
        (ok) => sendResponse({ ok, error: ok ? null : 'Falha ao copiar' }),
        (e) => sendResponse({ ok: false, error: String(e?.message || e) }),
      );
      return true;
    }
  });
})();
