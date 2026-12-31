// Barra/lista de elementos selecionados na pagina (picker da Fase 6).
// Mantem apenas estado de apresentacao; comandos de pagina ficam no main.js.
import { els } from './ui.js';
import { icon } from './icons.js';
import { formatSelectionLabel, normalizeSelections } from '../core/element-selection.js';

const state = {
  active: false,
  selections: [],
  busy: false,
  handlers: null,
};

let bound = false;

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'type') node.type = value;
    else if (key === 'title') node.title = value;
    else node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child == null) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

function renderList() {
  const list = els.elementList;
  if (!list) return;
  list.innerHTML = '';
  if (!state.selections.length) {
    list.hidden = true;
    return;
  }
  list.hidden = false;
  for (const item of state.selections) {
    const removeBtn = el('button', {
      type: 'button',
      class: 'btn-icon element-row-remove',
      title: `Remover elemento ${item.number}`,
      'aria-label': `Remover elemento ${item.number}`,
    });
    removeBtn.appendChild(icon('trash'));
    removeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.handlers?.onRemove(item.number);
    });

    const row = el('div', { class: 'element-row', 'data-number': String(item.number) },
      el('span', { class: 'element-row-number', text: String(item.number) }),
      el('div', { class: 'element-row-info', title: item.selector },
        el('div', { class: 'element-row-title', text: formatSelectionLabel(item) }),
        el('div', { class: 'element-row-text', text: item.text || item.selector }),
      ),
      removeBtn,
    );
    row.addEventListener('mouseenter', () => state.handlers?.onHover(item.number));
    row.addEventListener('mouseleave', () => state.handlers?.onHover(null));
    list.appendChild(row);
  }
}

function syncControls() {
  const count = state.selections.length;
  const active = state.active;
  if (els.elementPicker) els.elementPicker.hidden = !active && count === 0;
  if (els.elementPickToggle) {
    els.elementPickToggle.disabled = state.busy;
    els.elementPickToggle.classList.toggle('is-active', active);
    els.elementPickToggle.setAttribute('aria-pressed', String(active));
  }
  if (els.elementPickLabel) els.elementPickLabel.textContent = active ? 'Parar selecao' : 'Selecionar elementos';
  if (els.elementPickState) els.elementPickState.hidden = !active;
  if (els.elementPickCount) {
    els.elementPickCount.hidden = count === 0;
    els.elementPickCount.textContent = `${count} ${count === 1 ? 'selecionado' : 'selecionados'}`;
  }
  if (els.elementPickClear) els.elementPickClear.hidden = count === 0;
}

export function setPickerState(active, selections) {
  state.active = Boolean(active);
  state.selections = normalizeSelections(selections);
  syncControls();
  renderList();
}

export function setBusy(busy) {
  state.busy = Boolean(busy);
  syncControls();
}

export function initElementsView(handlers) {
  state.handlers = handlers;
  if (bound) return;
  bound = true;

  els.elementPickToggle?.addEventListener('click', () => {
    if (!state.busy) state.handlers?.onToggle();
  });
  els.elementPickClear?.addEventListener('click', () => {
    if (state.selections.length) state.handlers?.onClear();
  });
  syncControls();
  renderList();
}
