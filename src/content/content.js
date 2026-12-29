// Content script: roda na pagina, da a sidebar todo acesso ao DOM.
// ponytail: classico e autocontido (executeScript injeta arquivo classico) — JS puro,
// o minimo que da poder total ao agente.
(() => {
  // ponytail: injecao idempotente — re-injecao via executeScript e possivel a cada
  // chamada; o IIFE garante que redeclaracoes top-level nao explodam e o guard evita
  // registrar listener duplicado
  if (window.__aiSidebarInjected) return;
  window.__aiSidebarInjected = true;

  const ACTIONS = {
    // Extrai contexto rico da pagina para o agente
    get_page_context() {
      // ponytail: mapeia elementos interativos com identificadores unicos
      const interactive = [];
      const selectors = 'a, button, input, select, textarea, [role="button"], [onclick], [contenteditable], [tabindex]:not([tabindex="-1"])';
      document.querySelectorAll(selectors).forEach((el, i) => {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return; // invisivel
        interactive.push({
          ref: `el_${i}`,
          tag: el.tagName.toLowerCase(),
          type: el.type || null,
          // nunca envia valores de campos de senha ao LLM
          text: (el.type === 'password' ? '' : (el.innerText || el.value || '')).slice(0, 120),
          placeholder: el.placeholder || null,
          ariaLabel: el.getAttribute('aria-label'),
          href: el.href || null,
          selector: buildSelector(el),
          visible: rect.width > 0 && rect.height > 0,
        });
      });

      return {
        url: location.href,
        title: document.title,
        domReady: document.readyState,
        html: document.body?.innerHTML?.slice(0, 15000) || '',
        textContent: document.body?.innerText?.slice(0, 5000) || '',
        interactiveElements: interactive.slice(0, 80),
        metaDescription: document.querySelector('meta[name="description"]')?.content || null,
      };
    },

    // Executa JavaScript arbitrario na pagina.
    // ponytail: eval intencional — o usuario pediu "manipular o DOM como bem quiser".
    // O codigo roda no contexto da pagina do usuario, a pedido do usuario, em extensao
    // carregada manualmente pelo proprio usuario. Sem sandbox possivel mantendo esse poder.
    async execute_script({ code }) {
      // ponytail: tenta primeiro o mundo USER_SCRIPT via background (isento do CSP
      // da pagina); se a API nao estiver disponivel, cai no eval local de sempre.
      // Se o fallback tambem falhar (CSP estrito), o motivo real do userScripts vai
      // junto no erro — sem isso o agente ve so "CSP bloqueou" e nunca sabe que o
      // caminho certo esta desligado
      let reason = null;
      try {
        const resp = await chrome.runtime.sendMessage({ type: 'EXEC_SCRIPT', code });
        if (resp && !resp.needFallback) return resp;
        reason = resp?.error || resp?.reason || null;
      } catch {
        reason = 'background inacessivel';
      }
      try {
        const result = eval(code);
        return { success: true, result: result !== undefined ? String(result).slice(0, 2000) : null };
      } catch (e) {
        return { success: false, error: reason ? `${e.message} [userScripts: ${reason}]` : e.message };
      }
    },

    // Clica em um elemento por selector CSS
    click({ selector }) {
      const el = document.querySelector(selector);
      if (!el) return { success: false, error: 'Elemento nao encontrado' };
      el.click();
      return { success: true };
    },

    // Digita em um campo
    type({ selector, text, submit }) {
      const el = document.querySelector(selector);
      if (!el) return { success: false, error: 'Campo nao encontrado' };
      el.focus();
      // ponytail: simula input nativo para disparar eventos de framework (React, Vue...)
      const nativeSetter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype, 'value'
      )?.set || Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype, 'value'
      )?.set;
      if (nativeSetter) nativeSetter.call(el, text);
      else el.value = text;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      if (submit) {
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        el.form?.dispatchEvent(new Event('submit', { bubbles: true }));
      }
      return { success: true };
    },

    // Extrai texto de um elemento ou da pagina toda
    extract_text({ selector }) {
      if (selector) {
        const el = document.querySelector(selector);
        return { success: !!el, text: el?.innerText || null };
      }
      return { success: true, text: document.body?.innerText?.slice(0, 8000) || '' };
    },
  };

  // ponytail: constroi um selector CSS unico e curto para o elemento
  function buildSelector(el) {
    if (el.id) return `#${CSS.escape(el.id)}`;
    if (el.name) return `${el.tagName.toLowerCase()}[name="${CSS.escape(el.name)}"]`;
    const path = [];
    let current = el;
    while (current && current !== document.body) {
      let sel = current.tagName.toLowerCase();
      if (current.id) { sel = `#${CSS.escape(current.id)}`; path.unshift(sel); break; }
      const parent = current.parentElement;
      if (parent) {
        const siblings = Array.from(parent.children).filter(c => c.tagName === current.tagName);
        if (siblings.length > 1) sel += `:nth-of-type(${siblings.indexOf(current) + 1})`;
      }
      path.unshift(sel);
      current = parent;
      if (path.length > 4) break; // ponytail: profundidade maximo 4, suficiente na pratica
    }
    return path.join(' > ');
  }

  // Listener de mensagens da sidebar (via background)
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type !== 'FROM_SIDEBAR') return;

    const { action, params } = msg.payload;

    const handler = ACTIONS[action];
    if (!handler) {
      sendResponse({ success: false, error: `Acao desconhecida: ${action}` });
      return;
    }

    try {
      const result = handler(params || {});
      if (result instanceof Promise) {
        // ponytail: execute_script e assincrono (delega ao background);
        // as demais acoes continuam sincronas
        result.then(sendResponse, (e) => sendResponse({ success: false, error: e.message }));
        return true; // mantem o canal aberto para a resposta async
      }
      sendResponse(result);
    } catch (e) {
      sendResponse({ success: false, error: e.message });
    }
  });
})();
