// Cliente do offscreen document (service worker).
let creating = null;

async function hasOffscreen() {
  try {
    const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
    return contexts.length > 0;
  } catch {
    return false;
  }
}

export async function ensureOffscreen() {
  if (await hasOffscreen()) return;
  if (!creating) {
    creating = chrome.offscreen.createDocument({
      url: 'src/offscreen/offscreen.html',
      reasons: ['DOM_SCRAPING', 'CLIPBOARD'],
      justification: 'Executar GM_xmlhttpRequest e escrita de clipboard de userscripts',
    }).catch((e) => {
      // pode ja existir (corrida)
      if (!String(e?.message || e).includes('Only a single offscreen')) throw e;
    }).finally(() => { creating = null; });
  }
  await creating;
}

export async function callOffscreen(message) {
  await ensureOffscreen();
  return chrome.runtime.sendMessage({ target: 'sideagent-offscreen', ...message });
}

export async function clipboardWrite(data, info) {
  return callOffscreen({ type: 'offscreen.clipboard', data, info });
}
