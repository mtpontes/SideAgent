// Companion (world USER_SCRIPT default, <all_urls>, document_start, messaging):
// faz a ponte DOM entre scripts MAIN e o background.
(() => {
  if (globalThis.__sideagentCompanion) return;
  globalThis.__sideagentCompanion = true;

  const REQ_PREFIX = 'data-sa-req-';
  const RES_PREFIX = 'data-sa-res-';
  const PUSH_PREFIX = 'data-sa-push-';
  const REG_PREFIX = 'data-sa-reg-';
  const seenScripts = new Set();
  let port = null;
  let seq = 0;

  function root() {
    return document.documentElement;
  }

  function ensurePort() {
    if (port) return port;
    try {
      const token = globalThis.__sideagentCompanionToken || '';
      port = chrome.runtime.connect({ name: `sideagent-companion:${token}` });
    } catch (e) {
      return null;
    }
    port.onMessage.addListener((msg) => {
      if (!msg) return;
      try {
        if (msg.broadcast) {
          for (const sid of seenScripts) {
            const attr = `${PUSH_PREFIX}${sid}-${++seq}`;
            root().setAttribute(attr, JSON.stringify(msg.broadcast));
          }
          window.dispatchEvent(new Event('sideagent-push'));
          return;
        }
        if (!msg.scriptId) return;
        const sid = String(msg.scriptId).replace(/[^a-zA-Z0-9_-]/g, '_');
        const attr = `${PUSH_PREFIX}${sid}-${++seq}`;
        root().setAttribute(attr, JSON.stringify(msg.message));
        window.dispatchEvent(new Event('sideagent-push'));
      } catch (e) { /* ignore */ }
    });
    port.onDisconnect.addListener(() => { port = null; });
    return port;
  }

  function handleRequest(attrName, raw) {
    let req;
    try { req = JSON.parse(raw); } catch (e) { return; }
    const sid = String(req.scriptId || '').replace(/[^a-zA-Z0-9_-]/g, '_');
    if (sid) seenScripts.add(sid);
    const resAttr = `${RES_PREFIX}${sid}-${req.reqId}`;
    chrome.runtime.sendMessage({
      type: 'sideagent:request',
      scriptId: req.scriptId,
      token: req.token,
      method: req.method,
      args: req.args,
    }).then(
      (response) => {
        const ok = !(response && response.ok === false);
        const result = response && Object.prototype.hasOwnProperty.call(response, 'result')
          ? response.result
          : response;
        try {
          root().setAttribute(resAttr, JSON.stringify(ok ? { ok: true, result } : { ok: false, error: response.error }));
          window.dispatchEvent(new Event('sideagent-response'));
        } catch (e) { /* ignore */ }
      },
      (err) => {
        try {
          root().setAttribute(resAttr, JSON.stringify({ ok: false, error: String(err && err.message || err) }));
          window.dispatchEvent(new Event('sideagent-response'));
        } catch (e) { /* ignore */ }
      },
    );
  }

  function scanRegistrations() {
    const el = root();
    if (!el) return;
    for (const attr of Array.from(el.attributes)) {
      if (!attr.name.startsWith(REG_PREFIX)) continue;
      const sid = attr.name.slice(REG_PREFIX.length);
      if (sid) seenScripts.add(sid);
      el.removeAttribute(attr.name);
    }
  }

  window.addEventListener('sideagent-register', scanRegistrations);
  window.addEventListener('sideagent-request', () => {
    const el = root();
    if (!el) return;
    for (const attr of Array.from(el.attributes)) {
      if (!attr.name.startsWith(REQ_PREFIX)) continue;
      const value = attr.value;
      el.removeAttribute(attr.name);
      handleRequest(attr.name, value);
    }
  });

  ensurePort();
  scanRegistrations();
})();
