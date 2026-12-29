// Transporte do shim para scripts no world MAIN (sem chrome.runtime).
// Fala com o companion (USER_SCRIPT) via atributos do documentElement + eventos DOM.
// ponytail: a pagina consegue observar/forjar esse canal; scripts MAIN sao raw como TM.
(() => {
  if (globalThis.__sideagentTransportFactory) return;

  globalThis.__sideagentTransportFactory = ({ scriptId, token }) => {
    const sid = String(scriptId).replace(/[^a-zA-Z0-9_-]/g, '_');
    const handlers = [];
    const pending = new Map();
    let seq = 0;

    const REQ_PREFIX = `data-sa-req-${sid}-`;
    const RES_PREFIX = `data-sa-res-${sid}-`;
    const PUSH_PREFIX = `data-sa-push-${sid}-`;

    function root() {
      return document.documentElement;
    }

    function scanAndRemove(prefix) {
      const el = root();
      if (!el || typeof el.attributes === 'undefined') return [];
      const found = [];
      for (const attr of Array.from(el.attributes)) {
        if (!attr.name.startsWith(prefix)) continue;
        found.push([attr.name, attr.value]);
        el.removeAttribute(attr.name);
      }
      return found;
    }

    window.addEventListener('sideagent-response', () => {
      for (const [name, value] of scanAndRemove(RES_PREFIX)) {
        const id = name.slice(RES_PREFIX.length);
        const entry = pending.get(id);
        if (!entry) continue;
        pending.delete(id);
        try {
          const msg = JSON.parse(value);
          if (msg.ok) entry.resolve(msg.result);
          else entry.reject(new Error(msg.error || 'SideAgent bridge error'));
        } catch (e) {
          entry.reject(e);
        }
      }
    });

    window.addEventListener('sideagent-push', () => {
      for (const [, value] of scanAndRemove(PUSH_PREFIX)) {
        let msg;
        try { msg = JSON.parse(value); } catch (e) { continue; }
        for (const handler of handlers.slice()) {
          try { handler(msg); } catch (e) { /* ignore */ }
        }
      }
    });

    try {
      root().setAttribute(`data-sa-reg-${sid}`, '1');
      window.dispatchEvent(new Event('sideagent-register'));
    } catch (e) { /* ignore */ }

    return {
      send(req) {
        return new Promise((resolve, reject) => {
          const id = `r${++seq}`;
          pending.set(id, { resolve, reject });
          const attrName = `${REQ_PREFIX}${id}`;
          const payload = JSON.stringify({
            reqId: id,
            scriptId: req.scriptId || scriptId,
            token: req.token || token,
            method: req.method,
            args: req.args,
          });
          try {
            root().setAttribute(attrName, payload);
            window.dispatchEvent(new Event('sideagent-request'));
          } catch (e) {
            pending.delete(id);
            reject(e);
          }
        });
      },
      onMessage(handler) {
        handlers.push(handler);
      },
    };
  };
})();
