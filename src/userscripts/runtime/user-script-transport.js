// Transporte do shim para scripts no world USER_SCRIPT (tem chrome.runtime com messaging).
// Define globalThis.__sideagentTransportFactory({scriptId, token}).
(() => {
  if (globalThis.__sideagentTransportFactory) return;
  globalThis.__sideagentTransportFactory = ({ scriptId, token }) => {
    const handlers = [];
    let port = null;
    let portClosed = false;

    function ensurePort() {
      if (port) return port;
      try {
        port = chrome.runtime.connect({ name: `sideagent-us:${scriptId}:${token}` });
      } catch (e) {
        return null;
      }
      port.onMessage.addListener((msg) => {
        for (const handler of handlers.slice()) {
          try { handler(msg); } catch (e) { /* ignore */ }
        }
      });
      port.onDisconnect.addListener(() => {
        port = null;
        portClosed = true;
      });
      return port;
    }

    ensurePort();

    return {
      send(req) {
        if (!port) ensurePort();
        return chrome.runtime.sendMessage({
          type: 'sideagent:request',
          scriptId: req.scriptId || scriptId,
          token: req.token || token,
          method: req.method,
          args: req.args,
        }).then((res) => {
          if (res && res.ok === false) throw new Error(res.error || 'SideAgent request failed');
          return res && Object.prototype.hasOwnProperty.call(res, 'result') ? res.result : res;
        });
      },
      onMessage(handler) {
        handlers.push(handler);
        ensurePort();
      },
    };
  };
})();
