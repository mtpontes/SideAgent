// Content script: roda na pagina, da a sidebar todo acesso ao DOM.
// ponytail: classico e autocontido (executeScript injeta arquivo classico) - JS puro,
// o minimo que da poder total ao agente.
(() => {
  // ponytail: injecao idempotente - re-injecao via executeScript e possivel a cada
  // chamada; o IIFE garante que redeclaracoes top-level nao explodam e o guard evita
  // registrar listener duplicado
  if (window.__aiSidebarInjected) return;
  window.__aiSidebarInjected = true;

  // --- Picker de elementos (Fase 6) ---

  const PICK_LIMIT = 50;
  const MAX_TEXT = 160;
  const MAX_SELECTOR = 240;
  const HOST_ID = '__sideagent_picker_host';

  const pickState = {
    active: false,
    selections: [],
    nextNumber: 1,
    host: null,
    shadow: null,
    boxLayer: null,
    badgeLayer: null,
    hoverBox: null,
    focusBox: null,
    tip: null,
    hoverEl: null,
    focusEl: null,
    raf: 0,
    listenersBound: false,
    resizeObservers: new Map(),
  };

  const OVERLAY_CSS = `
    .sel-box, .hover-box, .focus-box, .sel-badge, .pick-tip {
      position: fixed;
      box-sizing: border-box;
      pointer-events: none;
      display: none;
    }
    .sel-box {
      border: 2px solid #f0883e;
      background: rgba(240, 136, 62, 0.16);
      border-radius: 3px;
      box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.45), 0 0 0 3px rgba(240, 136, 62, 0.25);
      transition: left 40ms linear, top 40ms linear, width 40ms linear, height 40ms linear;
    }
    .sel-badge {
      min-width: 22px;
      height: 22px;
      padding: 0 5px;
      border: 2px solid #1b1205;
      border-radius: 6px;
      background: #f0883e;
      color: #1b1205;
      font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
      font-size: 12px;
      font-weight: 800;
      line-height: 18px;
      text-align: center;
      box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.75), 0 2px 8px rgba(0, 0, 0, 0.45);
    }
    .hover-box {
      border: 2px solid #58a6ff;
      background: rgba(88, 166, 255, 0.16);
      border-radius: 3px;
      box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.35);
    }
    .focus-box {
      border: 2px solid #f0883e;
      background: rgba(240, 136, 62, 0.10);
      border-radius: 3px;
      box-shadow: 0 0 0 2px #fff, 0 0 0 5px rgba(240, 136, 62, 0.85), 0 0 16px rgba(240, 136, 62, 0.65);
    }
    .pick-tip {
      max-width: 320px;
      padding: 4px 8px;
      border-radius: 6px;
      border: 1px solid #30363d;
      background: #161b22;
      color: #e6edf3;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 11px;
      line-height: 1.35;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
    }
  `;

  function ensureOverlay() {
    if (pickState.host?.isConnected) return pickState.shadow;
    const host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;';
    const shadow = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = OVERLAY_CSS;
    const boxLayer = document.createElement('div');
    const badgeLayer = document.createElement('div');
    const hoverBox = document.createElement('div');
    hoverBox.className = 'hover-box';
    const focusBox = document.createElement('div');
    focusBox.className = 'focus-box';
    const tip = document.createElement('div');
    tip.className = 'pick-tip';
    shadow.append(style, boxLayer, badgeLayer, hoverBox, focusBox, tip);
    document.documentElement.appendChild(host);
    pickState.host = host;
    pickState.shadow = shadow;
    pickState.boxLayer = boxLayer;
    pickState.badgeLayer = badgeLayer;
    pickState.hoverBox = hoverBox;
    pickState.focusBox = focusBox;
    pickState.tip = tip;
    bindOverlayViewport();
    return shadow;
  }

  let overlayViewportBound = false;
  function bindOverlayViewport() {
    if (overlayViewportBound) return;
    overlayViewportBound = true;
    window.addEventListener('scroll', scheduleOverlayUpdate, true);
    window.addEventListener('resize', scheduleOverlayUpdate, true);
  }

  function scheduleOverlayUpdate() {
    if (pickState.raf) return;
    pickState.raf = requestAnimationFrame(() => {
      pickState.raf = 0;
      positionOverlay();
    });
  }

  function setBoxRect(node, rect) {
    node.style.left = `${rect.left}px`;
    node.style.top = `${rect.top}px`;
    node.style.width = `${Math.max(0, rect.width)}px`;
    node.style.height = `${Math.max(0, rect.height)}px`;
    node.style.display = 'block';
  }

  function isElementInDom(el) {
    return Boolean(el && el.isConnected && el.nodeType === 1);
  }

  function intersectsViewport(rect) {
    return rect.width > 0 && rect.height > 0
      && rect.right > 0 && rect.bottom > 0
      && rect.left < window.innerWidth && rect.top < window.innerHeight;
  }

  function positionOverlay() {
    if (!pickState.host?.isConnected) return;
    for (const rec of pickState.selections) {
      const el = resolveElement(rec);
      if (rec.box && rec.badge) {
        if (!el || !isElementInDom(el)) {
          rec.box.style.display = 'none';
          rec.badge.style.display = 'none';
          continue;
        }
        const rect = el.getBoundingClientRect();
        if (!intersectsViewport(rect)) {
          rec.box.style.display = 'none';
          rec.badge.style.display = 'none';
          continue;
        }
        setBoxRect(rec.box, rect);
        rec.badge.textContent = String(rec.number);
        rec.badge.style.display = 'block';
        const bw = rec.badge.offsetWidth || 22;
        const bh = rec.badge.offsetHeight || 22;
        const bx = Math.min(Math.max(2, rect.left - 6), Math.max(2, window.innerWidth - bw - 2));
        const by = Math.min(Math.max(2, rect.top - 10), Math.max(2, window.innerHeight - bh - 2));
        rec.badge.style.left = `${bx}px`;
        rec.badge.style.top = `${by}px`;
      }
    }

    // destaque da lista da sidebar
    if (pickState.focusEl && isElementInDom(pickState.focusEl)) {
      const rect = pickState.focusEl.getBoundingClientRect();
      if (intersectsViewport(rect)) setBoxRect(pickState.focusBox, rect);
      else pickState.focusBox.style.display = 'none';
    } else {
      pickState.focusBox.style.display = 'none';
    }

    // hover do modo de selecao
    if (pickState.active && pickState.hoverEl && isElementInDom(pickState.hoverEl)) {
      const rect = pickState.hoverEl.getBoundingClientRect();
      if (rect.width >= 0 && rect.height >= 0) {
        setBoxRect(pickState.hoverBox, rect);
        const selected = pickState.selections.find((rec) => resolveElement(rec) === pickState.hoverEl);
        const label = selectionLabelFromElement(pickState.hoverEl);
        pickState.tip.textContent = selected
          ? `${label} - Elemento ${selected.number} (selecionado)`
          : label;
        pickState.tip.style.display = 'block';
        const tw = pickState.tip.offsetWidth || 160;
        const th = pickState.tip.offsetHeight || 22;
        const tx = Math.min(Math.max(2, rect.left), Math.max(2, window.innerWidth - tw - 2));
        let ty = rect.top - th - 6;
        if (ty < 2) ty = Math.min(Math.max(2, rect.bottom + 6), Math.max(2, window.innerHeight - th - 2));
        pickState.tip.style.left = `${tx}px`;
        pickState.tip.style.top = `${ty}px`;
      } else {
        pickState.hoverBox.style.display = 'none';
        pickState.tip.style.display = 'none';
      }
    } else {
      pickState.hoverBox.style.display = 'none';
      pickState.tip.style.display = 'none';
    }
  }

  function resolveElement(rec) {
    if (!rec) return null;
    if (isElementInDom(rec.el)) return rec.el;
    try {
      const found = rec.selector ? document.querySelector(rec.selector) : null;
      if (found) rec.el = found;
      return found;
    } catch {
      return null;
    }
  }

  function selectionLabelFromElement(el) {
    const tag = el.tagName ? el.tagName.toLowerCase() : 'element';
    const id = el.id ? `#${el.id}` : '';
    const classes = Array.from(el.classList || []).slice(0, 3).map((c) => `.${c}`).join('');
    return `${tag}${id}${classes}`;
  }

  function snapshotRecord(rec) {
    const el = resolveElement(rec);
    if (!el) {
      return { ...(rec.fallback || {}), number: rec.number, ref: `sel_${rec.number}`, selector: rec.selector, visible: false };
    }
    rec.el = el;
    const snapshot = snapshotElement(el, rec.number, rec.selector);
    rec.fallback = snapshot;
    return snapshot;
  }

  function publicSelections() {
    return pickState.selections.map((rec) => snapshotRecord(rec));
  }

  function stateResult() {
    return { success: true, active: pickState.active, selections: publicSelections() };
  }

  function sendPickEvent(action, extra = {}) {
    try {
      chrome.runtime.sendMessage({ type: 'PICK_EVENT', action, ...extra });
    } catch { /* extensao recarregada */ }
  }

  function createSelectionVisual(rec, el) {
    ensureOverlay();
    const box = document.createElement('div');
    box.className = 'sel-box';
    const badge = document.createElement('div');
    badge.className = 'sel-badge';
    badge.textContent = String(rec.number);
    pickState.boxLayer.appendChild(box);
    pickState.badgeLayer.appendChild(badge);
    rec.box = box;
    rec.badge = badge;
    if (window.ResizeObserver) {
      try {
        const ro = new ResizeObserver(() => scheduleOverlayUpdate());
        ro.observe(el);
        pickState.resizeObservers.set(rec.number, ro);
      } catch { /* ignore */ }
    }
  }

  function pickElement(target) {
    const el = target instanceof Element ? target : target?.parentElement;
    if (!el || el === pickState.host) return;
    const selector = buildSelector(el);
    if (!selector) return;
    const existing = pickState.selections.find((rec) => rec.el === el || rec.selector === selector);
    if (existing) {
      const number = existing.number;
      removeSelection(number);
      pickState.hoverEl = el;
      scheduleOverlayUpdate();
      sendPickEvent('deselected', { number, selections: publicSelections() });
      return;
    }
    if (pickState.selections.length >= PICK_LIMIT) {
      sendPickEvent('limit_reached', { limit: PICK_LIMIT });
      return;
    }
    const number = pickState.nextNumber++;
    const snapshot = snapshotElement(el, number, selector);
    const rec = { number, selector, el, fallback: snapshot, box: null, badge: null };
    createSelectionVisual(rec, el);
    pickState.selections.push(rec);
    pickState.hoverEl = el;
    positionOverlay();
    sendPickEvent('selected', { selection: snapshot, selections: publicSelections() });
  }

  function removeSelection(number) {
    const index = pickState.selections.findIndex((rec) => rec.number === number);
    if (index < 0) return stateResult();
    const [rec] = pickState.selections.splice(index, 1);
    rec.box?.remove();
    rec.badge?.remove();
    pickState.resizeObservers.get(number)?.disconnect();
    pickState.resizeObservers.delete(number);
    if (pickState.focusEl === rec.el) pickState.focusEl = null;
    if (pickState.hoverEl === rec.el) pickState.hoverEl = null;
    scheduleOverlayUpdate();
    return stateResult();
  }

  function clearSelections() {
    for (const rec of pickState.selections) {
      rec.box?.remove();
      rec.badge?.remove();
      pickState.resizeObservers.get(rec.number)?.disconnect();
    }
    pickState.resizeObservers.clear();
    pickState.selections = [];
    pickState.nextNumber = 1;
    pickState.focusEl = null;
    if (pickState.hoverEl && !pickState.active) pickState.hoverEl = null;
    scheduleOverlayUpdate();
    return stateResult();
  }

  function highlightSelection(number, highlight) {
    if (!highlight) {
      pickState.focusEl = null;
      scheduleOverlayUpdate();
      return stateResult();
    }
    const rec = pickState.selections.find((item) => item.number === number);
    const el = rec ? resolveElement(rec) : null;
    pickState.focusEl = el;
    if (el) {
      const rect = el.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight) {
        try {
          el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        } catch {
          try { el.scrollIntoView(); } catch { /* ignore */ }
        }
      }
    }
    scheduleOverlayUpdate();
    return stateResult();
  }

  function updateHover(target) {
    if (!pickState.active) return;
    if (!(target instanceof Element)) return;
    if (pickState.hoverEl === target) return;
    pickState.hoverEl = target;
    scheduleOverlayUpdate();
  }

  function onPickerPointerMove(e) {
    if (!pickState.active) return;
    updateHover(e.target);
  }

  function onPickerPointerDown(e) {
    if (!pickState.active) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    if (e.button === 0) pickElement(e.target);
  }

  function onPickerBlockEvent(e) {
    if (!pickState.active) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
  }

  function onPickerKeyDown(e) {
    if (!pickState.active) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      stopPicker(true);
    }
  }

  function bindPickerListeners() {
    if (pickState.listenersBound) return;
    pickState.listenersBound = true;
    window.addEventListener('pointermove', onPickerPointerMove, true);
    window.addEventListener('mousemove', onPickerPointerMove, true);
    window.addEventListener('pointerdown', onPickerPointerDown, true);
    for (const ev of ['pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu']) {
      window.addEventListener(ev, onPickerBlockEvent, true);
    }
    window.addEventListener('keydown', onPickerKeyDown, true);
  }

  function unbindPickerListeners() {
    if (!pickState.listenersBound) return;
    pickState.listenersBound = false;
    window.removeEventListener('pointermove', onPickerPointerMove, true);
    window.removeEventListener('mousemove', onPickerPointerMove, true);
    window.removeEventListener('pointerdown', onPickerPointerDown, true);
    for (const ev of ['pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu']) {
      window.removeEventListener(ev, onPickerBlockEvent, true);
    }
    window.removeEventListener('keydown', onPickerKeyDown, true);
  }

  function startPicker() {
    ensureOverlay();
    pickState.active = true;
    pickState.hoverEl = null;
    bindPickerListeners();
    scheduleOverlayUpdate();
    return stateResult();
  }

  function stopPicker(notify) {
    if (!pickState.active) return stateResult();
    pickState.active = false;
    unbindPickerListeners();
    pickState.hoverEl = null;
    if (pickState.tip) pickState.tip.style.display = 'none';
    if (pickState.hoverBox) pickState.hoverBox.style.display = 'none';
    scheduleOverlayUpdate();
    const result = stateResult();
    if (notify) sendPickEvent('pick_stopped', { selections: result.selections });
    return result;
  }

  // --- Contexto / acoes da pagina ---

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
        pickerActive: pickState.active,
        selectedElements: publicSelections(),
        html: sanitizeHtmlForContext(document.body?.innerHTML?.slice(0, 15000) || ''),
        textContent: document.body?.innerText?.slice(0, 5000) || '',
        interactiveElements: interactive.slice(0, 80),
        metaDescription: document.querySelector('meta[name="description"]')?.content || null,
      };
    },

    start_element_pick() {
      return startPicker();
    },

    stop_element_pick() {
      return stopPicker(false);
    },

    get_selected_elements() {
      return stateResult();
    },

    remove_selected_element({ number }) {
      return removeSelection(Number(number));
    },

    clear_selected_elements() {
      return clearSelections();
    },

    highlight_selected_element({ number, highlight }) {
      return highlightSelection(Number(number), highlight !== false);
    },

    // Executa JavaScript arbitrario na pagina.
    // ponytail: eval intencional - o usuario pediu "manipular o DOM como bem quiser".
    // O codigo roda no contexto da pagina do usuario, a pedido do usuario, em extensao
    // carregada manualmente pelo proprio usuario. Sem sandbox possivel mantendo esse poder.
    async execute_script({ code }) {
      // ponytail: tenta primeiro o mundo USER_SCRIPT via background (isento do CSP
      // da pagina); se a API nao estiver disponivel, cai no eval local de sempre.
      // Se o fallback tambem falhar (CSP estrito), o motivo real do userScripts vai
      // junto no erro - sem isso o agente ve so "CSP bloqueou" e nunca sabe que o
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

  function cssEscape(value) {
    if (window.CSS?.escape) return CSS.escape(String(value));
    return String(value).replace(/[^a-zA-Z0-9_-]/g, '\\$&');
  }

  function attrEscape(value) {
    return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  }

  function isUniqueSelector(selector, el) {
    try {
      const found = document.querySelectorAll(selector);
      return found.length === 1 && found[0] === el;
    } catch {
      return false;
    }
  }

  // ponytail: constroi um selector CSS unico e curto para o elemento
  function buildSelector(el) {
    if (!el || el.nodeType !== 1) return '';
    const tag = el.tagName.toLowerCase();
    if (el.id) {
      const idSel = `#${cssEscape(el.id)}`;
      if (isUniqueSelector(idSel, el)) return idSel.slice(0, MAX_SELECTOR);
    }
    const name = el.getAttribute?.('name');
    if (name) {
      const nameSel = `${tag}[name="${attrEscape(name)}"]`;
      if (isUniqueSelector(nameSel, el)) return nameSel.slice(0, MAX_SELECTOR);
    }
    for (const attr of ['data-testid', 'aria-label']) {
      const value = el.getAttribute?.(attr);
      if (!value) continue;
      const attrSel = `${tag}[${attr}="${attrEscape(value)}"]`;
      if (isUniqueSelector(attrSel, el)) return attrSel.slice(0, MAX_SELECTOR);
    }

    const path = [];
    let current = el;
    while (current && current.nodeType === 1 && current !== document.documentElement) {
      let sel = current.tagName.toLowerCase();
      if (current.id) {
        path.unshift(`#${cssEscape(current.id)}`);
        const withId = path.join(' > ');
        if (isUniqueSelector(withId, el)) return withId.slice(0, MAX_SELECTOR);
        break;
      }
      const parent = current.parentElement;
      if (parent) {
        const siblings = Array.from(parent.children).filter((c) => c.tagName === current.tagName);
        if (siblings.length > 1) sel += `:nth-of-type(${siblings.indexOf(current) + 1})`;
      }
      path.unshift(sel);
      const candidate = path.join(' > ');
      if (isUniqueSelector(candidate, el)) return candidate.slice(0, MAX_SELECTOR);
      current = parent;
      if (path.length > 12) break;
    }
    return path.join(' > ').slice(0, MAX_SELECTOR) || tag;
  }

  function elementAttributes(el) {
    const attrs = {};
    const keys = ['role', 'aria-label', 'placeholder', 'title', 'alt', 'name', 'type', 'for', 'data-testid'];
    for (const key of keys) {
      const value = el.getAttribute?.(key);
      if (value == null || value === '') continue;
      attrs[key] = String(value).slice(0, 200);
    }
    const href = el.tagName.toLowerCase() === 'a' ? el.href : null;
    if (href) attrs.href = String(href).slice(0, 300);
    return attrs;
  }

  function sanitizeHtmlForContext(html) {
    return String(html || '').replace(/<input\b[^>]*>/gi, (tag) => {
      if (!/\btype\s*=\s*(?:"password"|'password'|password)(?=[\s/>])/i.test(tag)) return tag;
      return tag.replace(/\svalue\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    });
  }

  function visibleTextOf(el) {
    const tag = el.tagName.toLowerCase();
    const isFormControl = tag === 'input' || tag === 'textarea' || tag === 'select' || tag === 'option';
    if (isFormControl || el.isContentEditable) return '';
    if ((el.getAttribute?.('type') || '').toLowerCase() === 'password') return '';
    const text = el.innerText ?? el.textContent ?? '';
    return String(text).replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
  }

  function snapshotElement(el, number, selector) {
    const rect = el.getBoundingClientRect();
    const tag = el.tagName.toLowerCase();
    const attrs = elementAttributes(el);
    let visible = rect.width > 0 && rect.height > 0;
    try {
      const style = getComputedStyle(el);
      visible = visible && style.visibility !== 'hidden' && style.display !== 'none';
    } catch { /* ignore */ }
    return {
      number,
      ref: `sel_${number}`,
      selector,
      tag,
      id: el.id || null,
      classes: Array.from(el.classList || []).slice(0, 6),
      text: visibleTextOf(el),
      role: el.getAttribute('role') || attrs.role || null,
      ariaLabel: el.getAttribute('aria-label') || null,
      placeholder: el.getAttribute('placeholder') || null,
      href: el.tagName.toLowerCase() === 'a' ? (el.href || null) : null,
      name: el.getAttribute('name') || null,
      type: el.getAttribute('type') || null,
      attributes: attrs,
      visible,
      rect: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
    };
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
