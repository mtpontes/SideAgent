// Background service worker: roteia mensagens sidebar <-> content script
// ponytail: sem estado persistente — o historico de conversa vive na sidebar

// Abre a side panel e injeta o content script quando o usuario clica no icone
chrome.action.onClicked.addListener(async (tab) => {
  await chrome.sidePanel.open({ tabId: tab.id });

  // ponytail: injecao sob demanda — o manifest so declara permissao
  if (!tab.id || tab.url?.startsWith('chrome')) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['content.js'],
    });
  } catch {
    // ponytail: pagina do Chrome/webstore — silencioso, a sidebar lida com a ausencia
  }
});

// Roteamento generico: qualquer mensagem da sidebar vai pro content script
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'TO_PAGE') {
    chrome.tabs.sendMessage(msg.tabId, { type: 'FROM_SIDEBAR', payload: msg.payload }, (response) => {
      if (chrome.runtime.lastError) {
        sendResponse({ error: chrome.runtime.lastError.message });
      } else {
        sendResponse(response);
      }
    });
    return true; // resposta async
  }
});