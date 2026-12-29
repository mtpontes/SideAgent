// Execucao de script no mundo USER_SCRIPT via chrome.userScripts.
// ponytail: esse e o ponto de extensao da fase 2 (registry de userScripts + shim GM_*).

export async function execInPage(tabId, code) {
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
