// Ponte sidebar <-> pagina: injeta o content script e envia acoes.
import { MSG, CONTENT_SCRIPT_PATH } from '../shared/constants.js';

export async function injectContentScript(tabId) {
  // ponytail: re-injeta antes de cada chamada — se a aba recarregou, o listener
  // caiu; o guard interno do content.js evita registro duplicado
  await chrome.scripting.executeScript({
    target: { tabId },
    files: [CONTENT_SCRIPT_PATH],
  }).catch(() => {});
}

export async function sendToPage(tabId, action, params = {}) {
  if (!tabId) {
    // ponytail: fallback para a aba ativa
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) throw new Error('Nenhuma aba ativa encontrada');
    tabId = tab.id;
  }

  await injectContentScript(tabId);

  return chrome.runtime.sendMessage({
    type: MSG.TO_PAGE,
    tabId,
    payload: { action, params },
  });
}

export async function captureScreenshot(tabId = null, { format = 'png', quality } = {}) {
  let targetTab = null;
  if (tabId) targetTab = await chrome.tabs.get(tabId).catch(() => null);
  if (!targetTab) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    targetTab = tab || null;
  }
  if (!targetTab) return { success: false, error: 'Nenhuma aba de contexto encontrada' };
  try {
    const [active] = await chrome.tabs.query({ active: true, windowId: targetTab.windowId });
    if (!active || active.id !== targetTab.id) {
      return { success: false, error: 'A aba de contexto nao esta ativa; ative-a ou atualize o contexto para tirar screenshot' };
    }
    const fmt = format === 'jpeg' ? 'jpeg' : 'png';
    const options = { format: fmt };
    if (fmt === 'jpeg') options.quality = Math.min(100, Math.max(10, Number(quality) || 80));
    const dataUrl = await chrome.tabs.captureVisibleTab(targetTab.windowId, options);
    if (!dataUrl) return { success: false, error: 'Falha ao capturar screenshot' };
    return { success: true, screenshot: dataUrl, format: fmt };
  } catch (e) {
    return { success: false, error: String(e?.message || e) };
  }
}

export async function executePageToolCall(tabId, toolCall) {
  const { name, arguments: args } = toolCall.function;
  const parsedArgs = typeof args === 'string' ? JSON.parse(args) : (args || {});

  if (name === 'screenshot') {
    return captureScreenshot(tabId, { format: parsedArgs.format, quality: parsedArgs.quality });
  }

  const result = await sendToPage(tabId, name, parsedArgs);
  if (result && result.error && result.success === undefined) {
    return { success: false, error: result.error };
  }
  return result;
}
