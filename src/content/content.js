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

  function clampNumber(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.trunc(n)));
  }

  function querySelectorSafe(selector) {
    if (typeof selector !== 'string' || !selector.trim()) return null;
    try {
      return document.querySelector(selector);
    } catch {
      return null;
    }
  }

  function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    try {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const style = getComputedStyle(el);
      return style.display !== 'none' && style.visibility !== 'hidden';
    } catch {
      return false;
    }
  }

  function scrollIntoViewIfNeeded(el) {
    try {
      const rect = el.getBoundingClientRect();
      if (rect.top < 0 || rect.left < 0 || rect.bottom > window.innerHeight || rect.right > window.innerWidth) {
        el.scrollIntoView({ block: 'center', inline: 'nearest' });
      }
    } catch { /* ignore */ }
  }

  function safeElementText(el) {
    if (!el) return '';
    const tag = el.tagName?.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || (el.getAttribute?.('type') || '').toLowerCase() === 'password') return '';
    return String(el.innerText ?? el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  }

  function elementSummary(el) {
    return {
      tag: el.tagName.toLowerCase(),
      selector: buildSelector(el),
      text: safeElementText(el),
    };
  }

  function serializeScriptResult(value) {
    if (value === undefined) return null;
    if (typeof value === 'string') return value.slice(0, 4000);
    try {
      const json = JSON.stringify(value);
      if (json !== undefined) return json.slice(0, 4000);
    } catch { /* fallback */ }
    return String(value).slice(0, 4000);
  }

  function withTimeout(promise, ms, label = 'Tempo esgotado') {
    return new Promise((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        reject(new Error(`${label} (${ms}ms)`));
      }, ms);
      Promise.resolve(promise).then((value) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(value);
      }, (err) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  const INTERACTIVE_SELECTOR = 'a, button, input, select, textarea, [role="button"], [onclick], [contenteditable], [tabindex]:not([tabindex="-1"])';

  function collectInteractive(root, limit) {
    const nodes = [];
    if (root instanceof Element && root.matches(INTERACTIVE_SELECTOR)) nodes.push(root);
    if (root && typeof root.querySelectorAll === 'function') {
      root.querySelectorAll(INTERACTIVE_SELECTOR).forEach((el) => nodes.push(el));
    }
    const out = [];
    for (const el of nodes) {
      if (out.length >= limit) break;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      const tag = el.tagName.toLowerCase();
      const type = (el.getAttribute('type') || '').toLowerCase() || null;
      const label = el.getAttribute('aria-label')
        || (el.labels && el.labels[0] ? String(el.labels[0].innerText || '').trim().slice(0, 80) : null)
        || el.getAttribute('placeholder')
        || null;
      const item = {
        ref: `el_${out.length}`,
        tag,
        type,
        role: el.getAttribute('role') || (tag === 'a' ? 'link' : tag === 'button' ? 'button' : tag === 'select' ? 'combobox' : tag === 'textarea' ? 'textbox' : (tag === 'input' ? (type === 'checkbox' ? 'checkbox' : type === 'radio' ? 'radio' : 'textbox') : null)),
        text: (type === 'password' || tag === 'input' || tag === 'textarea' || tag === 'select') ? '' : String(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120),
        label,
        placeholder: el.getAttribute('placeholder') || null,
        ariaLabel: el.getAttribute('aria-label') || null,
        href: tag === 'a' ? (el.getAttribute('href') || null) : null,
        selector: buildSelector(el),
        visible: rect.width > 0 && rect.height > 0,
        disabled: Boolean(el.disabled || el.getAttribute('aria-disabled') === 'true'),
      };
      if (tag === 'input' && (type === 'checkbox' || type === 'radio')) item.checked = Boolean(el.checked);
      out.push(item);
    }
    return out;
  }

  function getPageContext(params = {}) {
    const selector = typeof params.selector === 'string' ? params.selector.trim() : '';
    let scope = null;
    if (selector) {
      scope = querySelectorSafe(selector);
      if (!scope) return { success: false, error: `Elemento nao encontrado: ${selector}` };
    }
    const maxChars = clampNumber(params.max_chars, 500, 20000, 8000);
    const interactiveLimit = clampNumber(params.interactive_limit, 1, 200, 80);
    const includeHtml = params.include_html === true;
    const includeText = params.include_text !== false;
    const root = scope || document.body || document.documentElement;
    const result = {
      url: location.href,
      title: document.title,
      domReady: document.readyState,
      pickerActive: pickState.active,
      selectedElements: publicSelections(),
    };
    if (scope) {
      const rect = scope.getBoundingClientRect();
      result.selector = selector;
      result.target = {
        ...elementSummary(scope),
        attributes: elementAttributes(scope),
        visible: isElementVisible(scope),
        rect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
      };
    } else {
      result.viewport = { width: window.innerWidth, height: window.innerHeight };
      result.scroll = { x: Math.round(window.scrollX), y: Math.round(window.scrollY) };
    }
    if (includeText) {
      const raw = String(root.innerText ?? root.textContent ?? '');
      result.textContent = raw.slice(0, maxChars);
      result.textTruncated = raw.length > maxChars;
    }
    if (includeHtml) {
      const raw = String((scope ? scope.outerHTML : document.body?.innerHTML) || '');
      result.html = sanitizeHtmlForContext(raw.slice(0, maxChars));
      result.htmlTruncated = raw.length > maxChars;
    }
    result.interactiveElements = collectInteractive(root, interactiveLimit);
    result.metaDescription = document.querySelector('meta[name="description"]')?.content || null;
    return result;
  }

  async function waitForCondition(check, timeoutMs) {
    return new Promise((resolve) => {
      const started = performance.now();
      let done = false;
      let observer = null;
      let pollTimer = null;
      let timeoutTimer = null;
      const finish = (ok) => {
        if (done) return;
        done = true;
        try { observer?.disconnect(); } catch { /* ignore */ }
        clearInterval(pollTimer);
        clearTimeout(timeoutTimer);
        resolve({ ok, waited_ms: Math.round(performance.now() - started) });
      };
      const test = () => {
        if (done) return;
        let result = false;
        try { result = Boolean(check()); } catch { result = false; }
        if (result) finish(true);
      };
      test();
      if (done) return;
      observer = new MutationObserver(() => test());
      observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true });
      pollTimer = setInterval(test, 120);
      timeoutTimer = setTimeout(() => finish(false), timeoutMs);
    });
  }

  // Fase 14.3: registro de desfazer em memoria (por documento/aba), teto 20.
  // ponytail: array simples; type/select_option guardam estado anterior,
  // execute_script com target guarda snapshot do elemento; sem target e nao
  // reversivel; click e nao reversivel.
  const UNDO_LIMIT = 20;
  const UNDO_SNAPSHOT_LIMIT = 200000;
  const undoStack = [];
  function recordUndo(entry) {
    undoStack.push(entry);
    if (undoStack.length > UNDO_LIMIT) undoStack.shift();
  }
  function setFieldValue(el, value) {
    if (el.isContentEditable) {
      el.textContent = value;
    } else {
      const tag = el.tagName.toLowerCase();
      const proto = tag === 'textarea' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, value); else el.value = value;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  const ACTIONS = {
    get_page_context(params) {
      return getPageContext(params || {});
    },

    start_element_pick() {
      return startPicker();
    },

    stop_element_pick() {
      return stopPicker(false);
    },

    get_selected_elements({ number } = {}) {
      if (number != null) {
        const rec = pickState.selections.find((item) => item.number === Number(number));
        if (!rec) return { success: false, error: `Elemento ${number} nao esta selecionado` };
        return { success: true, active: pickState.active, selection: snapshotRecord(rec) };
      }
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

    // Executa JavaScript arbitrario na pagina (aguarda Promise, serializa resultado).
    async execute_script({ code, timeout_ms, target }) {
      const timeoutMs = clampNumber(timeout_ms, 100, 15000, 5000);
      // Fase 14.3: com target, snapshot do elemento antes da execucao (desfazer
      // best-effort). Snapshot truncado nao e restauravel; sem target, nao reversivel.
      // ponytail: se o script mudar o atributo que compoe o target (ex.: id), o
      // undo pode nao reencontrar o elemento; restaurar outerHTML recria os nos
      // e perde listeners da pagina.
      const targetEl = target ? querySelectorSafe(target) : null;
      const fullSnapshot = targetEl ? String(targetEl.outerHTML) : null;
      const snapshot = fullSnapshot != null && fullSnapshot.length <= UNDO_SNAPSHOT_LIMIT ? fullSnapshot : null;
      const recordSnapshot = () => {
        if (!target) { recordUndo({ type: 'script', reversible: false }); return; }
        recordUndo({ type: 'element', selector: target, html: snapshot, truncated: fullSnapshot != null && snapshot == null });
      };
      let reason = null;
      try {
        const resp = await chrome.runtime.sendMessage({ type: 'EXEC_SCRIPT', code, timeoutMs });
        if (resp && !resp.needFallback) { if (resp.success) recordSnapshot(); return resp; }
        reason = resp?.error || resp?.reason || null;
      } catch {
        reason = 'background inacessivel';
      }
      try {
        const raw = eval(code);
        const value = await withTimeout(Promise.resolve(raw), timeoutMs);
        recordSnapshot();
        return { success: true, result: serializeScriptResult(value) };
      } catch (e) {
        return { success: false, error: reason ? `${e.message} [userScripts: ${reason}]` : e.message };
      }
    },

    undo_last_action() {
      const entry = undoStack.pop();
      if (!entry) return { success: false, error: 'Nenhuma acao para desfazer' };
      if (entry.type === 'field' || entry.type === 'select') {
        const el = querySelectorSafe(entry.selector);
        if (!el) return { success: false, error: `Elemento nao encontrado para desfazer: ${entry.selector}` };
        if (entry.type === 'select') {
          el.value = entry.value;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        } else {
          setFieldValue(el, entry.value);
        }
        return { success: true, undone: entry.type, selector: entry.selector };
      }
      if (entry.type === 'element') {
        if (entry.truncated) {
          return { success: false, error: 'Snapshot do elemento excedeu o limite (200k); nao e possivel restaurar com seguranca', undone: 'element', selector: entry.selector };
        }
        if (entry.html == null) {
          return { success: false, error: `Alvo nao encontrado na execucao; nao e possivel desfazer: ${entry.selector}`, undone: 'element', selector: entry.selector };
        }
        const el = querySelectorSafe(entry.selector);
        if (!el) return { success: false, error: `Alvo nao encontrado para desfazer: ${entry.selector}`, undone: 'element', selector: entry.selector };
        el.outerHTML = entry.html;
        return { success: true, undone: 'element', selector: entry.selector };
      }
      return { success: false, error: `Acao ${entry.type} nao e reversivel`, undone: entry.type };
    },

    click({ selector }) {
      const el = querySelectorSafe(selector);
      if (!el) return { success: false, error: `Elemento nao encontrado: ${selector}` };
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') return { success: false, error: 'Elemento desabilitado' };
      if (!isElementVisible(el)) return { success: false, error: 'Elemento nao visivel' };
      scrollIntoViewIfNeeded(el);
      const beforeUrl = location.href;
      try {
        if (typeof el.click === 'function') el.click();
        else el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      } catch (e) {
        return { success: false, error: e.message };
      }
      // Fase 14.3: click e registrado como nao reversivel (undo informa isso)
      recordUndo({ type: 'click', selector, reversible: false });
      return { success: true, ...elementSummary(el), urlChanged: location.href !== beforeUrl };
    },

    type({ selector, text, submit, clear }) {
      const el = querySelectorSafe(selector);
      if (!el) return { success: false, error: `Campo nao encontrado: ${selector}` };
      const tag = el.tagName.toLowerCase();
      const editable = el.isContentEditable || tag === 'input' || tag === 'textarea';
      if (!editable) {
        return { success: false, error: tag === 'select' ? 'Use select_option para <select>' : 'Elemento nao editavel' };
      }
      if (el.disabled || el.readOnly) return { success: false, error: 'Campo desabilitado ou somente leitura' };
      // Fase 14.3: guarda o valor anterior para undo_last_action
      const previousValue = el.isContentEditable ? (el.textContent || '') : (el.value || '');
      el.focus();
      const value = String(text ?? '');
      const shouldClear = clear !== false;
      if (el.isContentEditable) {
        if (shouldClear) el.textContent = value;
        else el.textContent = `${el.textContent || ''}${value}`;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        const proto = tag === 'textarea' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
        const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        const next = shouldClear ? value : `${el.value || ''}${value}`;
        if (nativeSetter) nativeSetter.call(el, next);
        else el.value = next;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      if (submit) {
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        const form = el.form || el.closest?.('form');
        if (form) {
          if (typeof form.requestSubmit === 'function') {
            try { form.requestSubmit(); } catch { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); }
          } else {
            form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
          }
        }
      }
      recordUndo({ type: 'field', selector, value: previousValue });
      return { success: true, tag, clear: shouldClear, submitted: Boolean(submit) };
    },

    extract_text({ selector, max_chars }) {
      const maxChars = clampNumber(max_chars, 1, 20000, 8000);
      if (selector) {
        const el = querySelectorSafe(selector);
        if (!el) return { success: false, error: `Elemento nao encontrado: ${selector}` };
        const raw = String(el.innerText ?? el.textContent ?? '');
        return { success: true, tag: el.tagName.toLowerCase(), text: raw.slice(0, maxChars), truncated: raw.length > maxChars };
      }
      const raw = String(document.body?.innerText ?? document.body?.textContent ?? '');
      return { success: true, text: raw.slice(0, maxChars), truncated: raw.length > maxChars };
    },

    async wait_for({ selector, text, state, timeout_ms }) {
      const hasSelector = typeof selector === 'string' && selector.trim() !== '';
      const hasText = typeof text === 'string' && text !== '';
      if (!hasSelector && !hasText) return { success: false, error: 'Informe selector ou text' };
      if (hasSelector) {
        try { document.querySelector(selector); } catch { return { success: false, error: `Seletor invalido: ${selector}` }; }
      }
      const condition = ['visible', 'attached', 'hidden'].includes(state) ? state : 'visible';
      const timeoutMs = clampNumber(timeout_ms, 50, 15000, 5000);
      const check = () => {
        if (hasSelector) {
          const el = querySelectorSafe(selector);
          if (condition === 'hidden') {
            if (!el || !isElementVisible(el)) return true;
            return false;
          }
          if (!el) return false;
          if (condition === 'attached') {
            if (!hasText) return true;
            return String(el.innerText ?? el.textContent ?? '').includes(text);
          }
          if (!isElementVisible(el)) return false;
          if (!hasText) return true;
          return String(el.innerText ?? el.textContent ?? '').includes(text);
        }
        const bodyText = String(document.body?.innerText ?? document.body?.textContent ?? '');
        const contains = bodyText.includes(text);
        return condition === 'hidden' ? !contains : contains;
      };
      const result = await waitForCondition(check, timeoutMs);
      const payload = {
        selector: hasSelector ? selector : undefined,
        text: hasText ? text : undefined,
        state: condition,
      };
      if (result.ok) return { success: true, found: true, waited_ms: result.waited_ms, ...payload };
      return {
        success: false,
        found: false,
        waited_ms: result.waited_ms,
        error: `Tempo esgotado aguardando ${payload.selector || `texto "${payload.text}"`} (${condition})`,
        ...payload,
      };
    },

    hover({ selector }) {
      const el = querySelectorSafe(selector);
      if (!el) return { success: false, error: `Elemento nao encontrado: ${selector}` };
      if (!isElementVisible(el)) return { success: false, error: 'Elemento nao visivel' };
      scrollIntoViewIfNeeded(el);
      const rect = el.getBoundingClientRect();
      const init = {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX: rect.left + rect.width / 2,
        clientY: rect.top + rect.height / 2,
      };
      try {
        if (typeof PointerEvent === 'function') {
          el.dispatchEvent(new PointerEvent('pointerover', { ...init, pointerType: 'mouse' }));
          el.dispatchEvent(new PointerEvent('pointermove', { ...init, pointerType: 'mouse' }));
        }
        el.dispatchEvent(new MouseEvent('mouseover', init));
        el.dispatchEvent(new MouseEvent('mouseenter', { ...init, bubbles: false }));
        el.dispatchEvent(new MouseEvent('mousemove', init));
      } catch (e) {
        return { success: false, error: e.message };
      }
      return { success: true, ...elementSummary(el) };
    },

    press_key({ key, selector, modifiers }) {
      if (typeof key !== 'string' || !key) return { success: false, error: 'key obrigatoria' };
      const el = selector ? querySelectorSafe(selector) : (document.activeElement && document.activeElement !== document.body ? document.activeElement : document.body);
      if (!el) return { success: false, error: `Elemento nao encontrado: ${selector}` };
      if (selector && !isElementVisible(el)) return { success: false, error: 'Elemento nao visivel' };
      try { el.focus?.({ preventScroll: true }); } catch { try { el.focus?.(); } catch { /* ignore */ } }
      const mods = Array.isArray(modifiers) ? modifiers.map((m) => String(m).toLowerCase()) : [];
      const init = {
        key,
        bubbles: true,
        cancelable: true,
        ctrlKey: mods.includes('control') || mods.includes('ctrl'),
        shiftKey: mods.includes('shift'),
        altKey: mods.includes('alt'),
        metaKey: mods.includes('meta'),
      };
      const target = el || document.body;
      target.dispatchEvent(new KeyboardEvent('keydown', init));
      if (key.length === 1 || key === 'Enter') target.dispatchEvent(new KeyboardEvent('keypress', init));
      target.dispatchEvent(new KeyboardEvent('keyup', init));
      return {
        success: true,
        key,
        modifiers: mods,
        tag: target.tagName?.toLowerCase() || 'body',
        selector: selector ? buildSelector(target) : null,
      };
    },

    scroll({ selector, direction, amount }) {
      if (selector) {
        const el = querySelectorSafe(selector);
        if (!el) return { success: false, error: `Elemento nao encontrado: ${selector}` };
        try {
          el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'auto' });
        } catch (e) {
          return { success: false, error: e.message };
        }
        const rect = el.getBoundingClientRect();
        return {
          success: true,
          selector: buildSelector(el),
          tag: el.tagName.toLowerCase(),
          scrollX: Math.round(window.scrollX),
          scrollY: Math.round(window.scrollY),
          rect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
        };
      }
      const dir = ['down', 'up', 'top', 'bottom'].includes(direction) ? direction : 'down';
      const px = clampNumber(amount, 1, 100000, 400);
      if (dir === 'top') window.scrollTo({ top: 0, behavior: 'auto' });
      else if (dir === 'bottom') window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'auto' });
      else window.scrollBy({ top: dir === 'down' ? px : -px, behavior: 'auto' });
      return { success: true, direction: dir, scrollX: Math.round(window.scrollX), scrollY: Math.round(window.scrollY) };
    },

    select_option({ selector, value, label }) {
      const el = querySelectorSafe(selector);
      if (!el) return { success: false, error: `Elemento nao encontrado: ${selector}` };
      if (el.tagName.toLowerCase() !== 'select') return { success: false, error: 'Elemento nao e um <select>' };
      const hasValue = value !== undefined && value !== null && String(value) !== '';
      const hasLabel = label !== undefined && label !== null && String(label) !== '';
      if (!hasValue && !hasLabel) return { success: false, error: 'Informe value ou label' };
      const options = Array.from(el.options || []);
      let option = null;
      if (hasValue) {
        option = options.find((o) => o.value === String(value)) || null;
      } else {
        const wanted = String(label).trim();
        option = options.find((o) => o.textContent.trim() === wanted)
          || options.find((o) => o.textContent.trim().toLowerCase() === wanted.toLowerCase())
          || null;
      }
      if (!option) return { success: false, error: 'Opcao nao encontrada' };
      if (option.disabled) return { success: false, error: 'Opcao desabilitada' };
      // Fase 14.3: guarda a selecao anterior para undo_last_action
      const previousValue = el.value;
      el.focus?.();
      el.value = option.value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      recordUndo({ type: 'select', selector, value: previousValue });
      return { success: true, selector: buildSelector(el), value: option.value, label: option.textContent.trim() };
    },

    extract_links({ selector, limit }) {
      let scope = document;
      if (selector) {
        scope = querySelectorSafe(selector);
        if (!scope) return { success: false, error: `Elemento nao encontrado: ${selector}` };
      }
      const max = clampNumber(limit, 1, 200, 100);
      const nodes = [];
      if (scope instanceof Element && scope.matches?.('a[href]')) nodes.push(scope);
      if (scope.querySelectorAll) scope.querySelectorAll('a[href]').forEach((a) => nodes.push(a));
      const seen = new Set();
      const links = [];
      let truncated = false;
      for (const a of nodes) {
        if (links.length >= max) { truncated = true; break; }
        const href = a.href || '';
        if (!href || /^javascript:/i.test(href)) continue;
        if (seen.has(href)) continue;
        seen.add(href);
        const text = String(a.innerText || a.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 160)
          || a.getAttribute('aria-label') || a.title || '';
        links.push({ text, href, selector: buildSelector(a) });
      }
      return { success: true, links, count: links.length, truncated };
    },

    extract_table({ selector }) {
      const scope = querySelectorSafe(selector);
      if (!scope) return { success: false, error: `Elemento nao encontrado: ${selector}` };
      let table = null;
      if (scope.tagName.toLowerCase() === 'table') table = scope;
      else table = scope.querySelector?.('table') || null;
      if (!table) return { success: false, error: 'Nenhuma tabela encontrada no seletor' };
      const maxRows = 200;
      const maxCols = 50;
      const cellText = (cell) => String(cell.innerText ?? cell.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);
      const rowCells = (row) => Array.from(row.cells || []).slice(0, maxCols).map(cellText);
      const allRows = Array.from(table.rows || []);
      let headerRow = table.tHead?.rows?.[0] || null;
      if (!headerRow && allRows[0] && allRows[0].querySelectorAll('th').length > 0) headerRow = allRows[0];
      let truncated = false;
      const headers = headerRow ? rowCells(headerRow) : null;
      if (headerRow && headerRow.cells.length > maxCols) truncated = true;
      const dataRows = allRows.filter((row) => row !== headerRow);
      if (dataRows.length > maxRows) truncated = true;
      const rows = [];
      for (const row of dataRows.slice(0, maxRows)) {
        if (row.cells.length > maxCols) truncated = true;
        rows.push(rowCells(row));
      }
      return {
        success: true,
        selector: buildSelector(table),
        headers,
        rows,
        rowCount: rows.length,
        truncated,
      };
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
