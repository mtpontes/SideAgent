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

export async function captureScreenshot() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return null;
  return chrome.tabs.captureVisibleTab(null, { format: 'png' });
}

export async function executePageToolCall(tabId, toolCall) {
  const { name, arguments: args } = toolCall.function;
  const parsedArgs = typeof args === 'string' ? JSON.parse(args) : (args || {});

  if (name === 'screenshot') {
    const dataUrl = await captureScreenshot();
    return { success: true, screenshot: dataUrl };
  }

  return sendToPage(tabId, name, parsedArgs);
}
