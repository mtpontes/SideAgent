// Background service worker (ES module): roteia mensagens sidebar <-> content script.
// ponytail: sem estado persistente — o historico vive na sidebar e (fase 2) o store
// de scripts vive em chrome.storage.local.
import { MSG, CONTENT_SCRIPT_PATH } from '../shared/constants.js';
import { execInPage } from './exec-script.js';

// ponytail: o mundo USER_SCRIPT herda por padrao o CSP da extensao (MV3), que bloqueia
// eval; configureWorld libera unsafe-eval so nesse mundo isolado, nunca na pagina.
// Sem a API userScripts (Chrome antigo), content.js cai no eval local.
try {
  chrome.userScripts?.configureWorld({ csp: "script-src 'self' 'unsafe-eval'" })
    ?.catch?.((e) => console.warn('configureWorld falhou:', e));
} catch { /* API indisponivel — fallback no content.js cuida disso */ }

// Abre a side panel e injeta o content script quando o usuario clica no icone
chrome.action.onClicked.addListener(async (tab) => {
  await chrome.sidePanel.open({ tabId: tab.id });

  // ponytail: injecao sob demanda — o manifest so declara permissao
  if (!tab.id || tab.url?.startsWith('chrome')) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: [CONTENT_SCRIPT_PATH],
    });
  } catch {
    // ponytail: pagina do Chrome/webstore — silencioso, a sidebar lida com a ausencia
  }
});

const HANDLERS = {
  // Roteamento generico: qualquer mensagem da sidebar vai pro content script
  [MSG.TO_PAGE](msg, _sender, sendResponse) {
    chrome.tabs.sendMessage(msg.tabId, { type: MSG.FROM_SIDEBAR, payload: msg.payload }, (response) => {
      if (chrome.runtime.lastError) {
        sendResponse({ error: chrome.runtime.lastError.message });
      } else {
        sendResponse(response);
      }
    });
  },

  // ponytail: executa codigo do execute_script no mundo USER_SCRIPT via userScripts —
  // esse mundo e isento do CSP da pagina, entao eval funciona em paginas restritas.
  // Se a API nao existe (Chrome < 135 ou toggle desligado), responde needFallback
  // e o content.js tenta o eval local como antes.
  [MSG.EXEC_SCRIPT](msg, sender, sendResponse) {
    execInPage(msg.tabId || sender.tab?.id, msg.code).then(sendResponse);
  },
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const handler = HANDLERS[msg.type];
  if (!handler) return;
  handler(msg, sender, sendResponse);
  return true; // resposta async
});
