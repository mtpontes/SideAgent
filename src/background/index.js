// Background service worker (ES module): roteia sidebar <-> content script e
// gerencia userscripts (store/registry/bridge/commits).
import { MSG, CONTENT_SCRIPT_PATH } from '../shared/constants.js';
import { execInPage } from './exec-script.js';
import { handleUsCommand } from './userscripts/commands.js';
import { handleMcpCommand, handleMcpEvent } from './mcp/manager.js';
import { reconcile } from './userscripts/registry.js';
import { initUpdateAlarm } from './userscripts/update.js';
import './userscripts/xhr.js';
import './userscripts/downloads.js';
import './userscripts/notifications.js';
import './userscripts/audio.js';
import './userscripts/urlchange.js';
import './userscripts/install-intercept.js';

const WORLD_CSP = "script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src * 'unsafe-inline' data: blob:";

// ponytail: o mundo USER_SCRIPT herda por padrao o CSP da extensao (MV3), que bloqueia
// eval; configureWorld libera unsafe-eval so nesse mundo isolado, nunca na pagina.
// Sem a API userScripts (Chrome antigo), content.js cai no eval local.
try {
  chrome.userScripts?.configureWorld({ csp: WORLD_CSP, messaging: true })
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

// Ciclo de vida dos userscripts: registros sao limpos em update da extensao
chrome.runtime.onInstalled?.addListener(() => {
  reconcile().catch((e) => console.warn('SideAgent reconcile:', e));
  initUpdateAlarm().catch(() => {});
});

chrome.runtime.onStartup?.addListener(() => {
  reconcile().catch((e) => console.warn('SideAgent reconcile startup:', e));
  initUpdateAlarm().catch(() => {});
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
    execInPage(msg.tabId || sender.tab?.id, msg.code, msg.timeoutMs).then(sendResponse);
  },

  [MSG.US_CMD](msg, _sender, sendResponse) {
    handleUsCommand(msg).then(sendResponse);
  },

  [MSG.MCP_CMD](msg, _sender, sendResponse) {
    handleMcpCommand(msg).then(sendResponse);
  },
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.target === 'sideagent-bg' && msg.type === 'mcp.sseEvent') {
    handleMcpEvent(msg).catch(() => {});
    return;
  }
  const handler = HANDLERS[msg?.type];
  if (!handler) return;
  handler(msg, sender, sendResponse);
  return true; // resposta async
});
