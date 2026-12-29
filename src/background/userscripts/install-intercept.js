// Interceptacao automatica de navegacoes para *.user.js -> pagina interna de instalacao.
const AUTO_KEY = 'us:autoIntercept';

export function isUserJsUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    return /\.user\.js$/i.test(u.pathname);
  } catch {
    return false;
  }
}

async function autoInterceptEnabled() {
  const data = await chrome.storage.local.get(AUTO_KEY);
  return data[AUTO_KEY] !== false;
}

if (typeof chrome !== 'undefined' && chrome.webNavigation?.onBeforeNavigate) {
  chrome.webNavigation.onBeforeNavigate.addListener(async (details) => {
    if (details.frameId !== 0) return;
    if (details.tabId == null || details.tabId < 0) return;
    if (!isUserJsUrl(details.url)) return;
    try {
      if (!(await autoInterceptEnabled())) return;
      const target = chrome.runtime.getURL(
        `src/install/install.html?url=${encodeURIComponent(details.url)}`,
      );
      await chrome.tabs.update(details.tabId, { url: target });
    } catch {
      // falha ao interceptar: deixa o navegador seguir o fluxo normal
    }
  });
}
