// Background service worker: roteia mensagens sidebar <-> content script
// ponytail: sem estado persistente — o historico de conversa vive na sidebar

// ponytail: o mundo USER_SCRIPT herda por padrao o CSP da extensao (MV3),
// que bloqueia eval; configureWorld libera unsafe-eval so nesse mundo isolado,
// nunca na pagina. Sem a API userScripts (Chrome antigo), content.js cai no eval local.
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

  // ponytail: executa codigo do execute_script no mundo USER_SCRIPT via userScripts —
  // esse mundo e isento do CSP da pagina, entao eval funciona em paginas restritas.
  // Se a API nao existe (Chrome < 135 ou toggle desligado), responde needFallback
  // e o content.js tenta o eval local como antes.
  if (msg.type === 'EXEC_SCRIPT') {
    execInPage(msg.tabId || sender.tab?.id, msg.code).then(sendResponse);
    return true; // resposta async
  }
});

async function execInPage(tabId, code) {
  // ponytail: motivo explicito — no Chrome 138+ o toggle "Allow user scripts"
  // deixa chrome.userScripts undefined; sem isso o agente ve so o erro do CSP
  // do fallback local e nunca sabe que o caminho certo esta desligado
  if (!chrome.userScripts?.execute) {
    return {
      needFallback: true,
      reason: 'API userScripts indisponivel: no Chrome 138+ ative "Allow user scripts" '
        + 'em chrome://extensions (Detalhes da extensao) e recarregue a extensao',
    };
  }
  if (!tabId) return { needFallback: true };

  // ponytail: codigo embutido via JSON.stringify — escapamento seguro de aspas/quebras
  const wrapper = `(async () => {
    try {
      const r = eval(${JSON.stringify(code)});
      return { success: true, result: r !== undefined ? String(r).slice(0, 2000) : null };
    } catch (e) {
      return { success: false, error: e.message };
    }
  })()`;

  try {
    const [injection] = await chrome.userScripts.execute({
      injectImmediately: true,
      js: [{ code: wrapper }],
      target: { tabId },
    });
    if (injection?.error) return { needFallback: true, error: injection.error };
    return injection?.result ?? { needFallback: true, error: 'userScripts.execute retornou resultado vazio' };
  } catch (e) {
    return { needFallback: true, error: e.message };
  }
}