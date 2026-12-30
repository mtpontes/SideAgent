// Execucao de script no mundo USER_SCRIPT via chrome.userScripts.
// ponytail: esse e o ponto de extensao da fase 2 (registry de userScripts + shim GM_*).

export async function execInPage(tabId, code, timeoutMs = 5000) {
  // ponytail: motivo explicito - no Chrome 138+ o toggle "Allow user scripts"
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
  const ms = Math.min(15000, Math.max(100, Number(timeoutMs) || 5000));

  // ponytail: codigo embutido via JSON.stringify - escapamento seguro de aspas/quebras
  const wrapper = `(async () => {
    const __ser = (v) => {
      if (v === undefined) return null;
      if (typeof v === 'string') return v.slice(0, 4000);
      try {
        const j = JSON.stringify(v);
        if (j !== undefined) return j.slice(0, 4000);
      } catch (e) { /* fallback */ }
      return String(v).slice(0, 4000);
    };
    try {
      const r = await Promise.resolve(eval(${JSON.stringify(code)}));
      return { success: true, result: __ser(r) };
    } catch (e) {
      return { success: false, error: e && e.message ? e.message : String(e) };
    }
  })()`;

  try {
    const executePromise = chrome.userScripts.execute({
      injectImmediately: true,
      js: [{ code: wrapper }],
      target: { tabId },
    }).then(([injection]) => {
      if (injection?.error) return { needFallback: true, error: injection.error };
      return injection?.result ?? { needFallback: true, error: 'userScripts.execute retornou resultado vazio' };
    });
    const timeoutPromise = new Promise((resolve) => {
      setTimeout(() => resolve({ success: false, error: `Tempo esgotado (${ms}ms)` }), ms);
    });
    return await Promise.race([executePromise, timeoutPromise]);
  } catch (e) {
    return { needFallback: true, error: e.message };
  }
}
