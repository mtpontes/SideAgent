// Dropdown custom acessivel para selects nativos: mantem o <select> como fonte
// de valor/eventos e troca a parte visual por trigger + menu estilizado.
const ENHANCED = new WeakSet();
const META = new WeakMap();
let openState = null;
let menuCounter = 0;
let observer = null;

function optionItems(select) {
  return Array.from(select.options || []);
}

function closeMenu(restoreFocus = false) {
  if (!openState) return;
  const { select, meta, menu } = openState;
  openState = null;
  window.removeEventListener('resize', onViewportChange);
  window.removeEventListener('scroll', onScroll, true);
  document.removeEventListener('mousedown', onDocMouseDown, true);
  menu.remove();
  meta.menu = null;
  meta.trigger.setAttribute('aria-expanded', 'false');
  meta.trigger.removeAttribute('aria-controls');
  meta.activeIndex = -1;
  if (restoreFocus && meta.trigger.isConnected) meta.trigger.focus();
  void select;
}

function onViewportChange() {
  closeMenu(false);
}

function onScroll(e) {
  if (openState?.menu?.contains(e.target)) return;
  closeMenu(false);
}

function onDocMouseDown(e) {
  if (!openState) return;
  const { meta, menu } = openState;
  if (menu.contains(e.target) || meta.trigger.contains(e.target)) return;
  closeMenu(false);
}

function positionMenu(menu, trigger) {
  const rect = trigger.getBoundingClientRect();
  const margin = 8;
  const maxWidth = Math.max(120, window.innerWidth - margin * 2);
  const width = Math.min(Math.max(rect.width, 150), maxWidth);
  menu.style.width = `${width}px`;
  menu.style.left = `${Math.min(Math.max(margin, rect.left), window.innerWidth - width - margin)}px`;
  menu.style.top = `${rect.bottom + 4}px`;
  const menuHeight = menu.offsetHeight;
  if (rect.bottom + 4 + menuHeight > window.innerHeight - margin && rect.top - 4 - menuHeight >= margin) {
    menu.style.top = `${rect.top - 4 - menuHeight}px`;
  }
}

function syncTrigger(select) {
  const meta = META.get(select);
  if (!meta) return;
  const selected = select.selectedOptions?.[0] || optionItems(select)[select.selectedIndex] || null;
  const text = selected ? selected.textContent : '';
  meta.valueEl.textContent = text;
  meta.trigger.title = select.title || text || select.getAttribute('aria-label') || '';
  const aria = select.getAttribute('aria-label') || select.title || text;
  if (aria) meta.trigger.setAttribute('aria-label', aria);
  meta.trigger.disabled = select.disabled;
  if (openState?.select === select) renderOpenMenu(select);
}

function choose(select, index) {
  const options = optionItems(select);
  const option = options[index];
  if (!option || option.disabled) return;
  const meta = META.get(select);
  const changed = select.selectedIndex !== index;
  closeMenu(false);
  if (changed) {
    select.value = option.value;
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
  } else {
    syncTrigger(select);
  }
  if (meta?.trigger?.isConnected && !meta.trigger.disabled) meta.trigger.focus();
}

function renderOpenMenu(select) {
  if (!openState || openState.select !== select) return;
  const { menu, meta } = openState;
  const options = optionItems(select);
  const previousIndex = openState.activeIndex;
  menu.innerHTML = '';
  if (!options.length) {
    const empty = document.createElement('div');
    empty.className = 'dropdown-empty';
    empty.textContent = 'Sem opcoes';
    menu.appendChild(empty);
    openState.activeIndex = -1;
    return;
  }
  options.forEach((option, index) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'dropdown-option';
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', String(index === select.selectedIndex));
    item.dataset.index = String(index);
    item.disabled = Boolean(option.disabled);
    item.textContent = option.textContent;
    item.title = option.textContent;
    item.tabIndex = -1;
    item.addEventListener('mousedown', (e) => e.preventDefault());
    item.addEventListener('click', (e) => {
      e.preventDefault();
      choose(select, index);
    });
    menu.appendChild(item);
  });
  const nextIndex = Math.min(Math.max(0, previousIndex >= 0 ? previousIndex : Math.max(0, select.selectedIndex)), options.length - 1);
  setActiveOption(nextIndex, false);
  positionMenu(menu, meta.trigger);
}

function enabledIndices(menu) {
  return Array.from(menu.querySelectorAll('.dropdown-option'))
    .map((el, index) => (el.disabled ? -1 : index))
    .filter((index) => index >= 0);
}

function setActiveOption(index, focus = true) {
  if (!openState) return;
  const items = Array.from(openState.menu.querySelectorAll('.dropdown-option'));
  if (!items.length) return;
  const clamped = Math.min(Math.max(0, index), items.length - 1);
  openState.activeIndex = clamped;
  items.forEach((item, i) => item.classList.toggle('is-active', i === clamped));
  if (focus) items[clamped].focus({ preventScroll: true });
}

function moveActive(delta) {
  if (!openState) return;
  const items = Array.from(openState.menu.querySelectorAll('.dropdown-option'));
  if (!items.length) return;
  const enabled = enabledIndices(openState.menu);
  if (!enabled.length) return;
  const currentPos = enabled.indexOf(openState.activeIndex);
  const nextPos = currentPos < 0
    ? (delta > 0 ? 0 : enabled.length - 1)
    : (currentPos + delta + enabled.length) % enabled.length;
  setActiveOption(enabled[nextPos]);
}

function openMenu(select, mode = 'selected') {
  if (!select || select.disabled) return;
  if (openState?.select === select) return;
  closeMenu(false);
  const meta = META.get(select);
  if (!meta || !meta.trigger.isConnected) return;
  const menu = document.createElement('div');
  menu.className = 'dropdown-menu';
  menu.id = `dropdown-menu-${++menuCounter}`;
  menu.setAttribute('role', 'listbox');
  if (select.getAttribute('aria-label')) menu.setAttribute('aria-label', select.getAttribute('aria-label'));
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveActive(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveActive(-1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      const enabled = enabledIndices(menu);
      if (enabled.length) setActiveOption(enabled[0]);
    } else if (e.key === 'End') {
      e.preventDefault();
      const enabled = enabledIndices(menu);
      if (enabled.length) setActiveOption(enabled[enabled.length - 1]);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (openState?.activeIndex >= 0) choose(select, openState.activeIndex);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeMenu(true);
    } else if (e.key === 'Tab') {
      closeMenu(true);
    }
  });
  openState = { select, meta, menu, activeIndex: -1 };
  meta.menu = menu;
  meta.trigger.setAttribute('aria-expanded', 'true');
  meta.trigger.setAttribute('aria-controls', menu.id);
  document.body.appendChild(menu);
  document.addEventListener('mousedown', onDocMouseDown, true);
  window.addEventListener('resize', onViewportChange);
  window.addEventListener('scroll', onScroll, true);
  const options = optionItems(select);
  const selectedIndex = select.selectedIndex >= 0 ? select.selectedIndex : 0;
  renderOpenMenu(select);
  if (mode === 'last') {
    const enabled = enabledIndices(menu);
    if (enabled.length) setActiveOption(enabled[enabled.length - 1]);
  } else if (mode === 'first') {
    const enabled = enabledIndices(menu);
    if (enabled.length) setActiveOption(enabled[0]);
  } else if (options.length) {
    setActiveOption(selectedIndex);
  }
}

export function enhanceSelect(select) {
  if (!select || select.tagName !== 'SELECT' || ENHANCED.has(select)) return;
  if (select.multiple || select.size > 1) return;
  ENHANCED.add(select);

  const wrapper = document.createElement('span');
  wrapper.className = 'dropdown';
  select.parentNode.insertBefore(wrapper, select);
  wrapper.appendChild(select);
  select.classList.add('dropdown-native');
  select.hidden = true;
  select.tabIndex = -1;

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'select dropdown-trigger';
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  const valueEl = document.createElement('span');
  valueEl.className = 'dropdown-value';
  trigger.appendChild(valueEl);
  wrapper.appendChild(trigger);

  const meta = { wrapper, trigger, valueEl, menu: null, activeIndex: -1 };
  META.set(select, meta);

  const proto = window.HTMLSelectElement?.prototype;
  const valueDesc = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null;
  if (valueDesc?.get && valueDesc?.set) {
    try {
      Object.defineProperty(select, 'value', {
        configurable: true,
        get() { return valueDesc.get.call(select); },
        set(value) {
          valueDesc.set.call(select, value);
          syncTrigger(select);
        },
      });
    } catch { /* usa sync por observer/eventos */ }
  }

  const selectObserver = new MutationObserver(() => {
    if (!select.isConnected) { selectObserver.disconnect(); return; }
    syncTrigger(select);
  });
  selectObserver.observe(select, {
    childList: true,
    attributes: true,
    attributeFilter: ['disabled', 'aria-label', 'title'],
  });

  trigger.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (trigger.disabled) return;
    if (openState?.select === select) closeMenu(false);
    else openMenu(select);
  });
  trigger.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (openState?.select === select) moveActive(e.key === 'ArrowDown' ? 1 : -1);
      else openMenu(select, e.key === 'ArrowUp' ? 'last' : 'first');
    } else if (e.key === 'Escape' && openState?.select === select) {
      e.preventDefault();
      closeMenu(true);
    }
  });

  syncTrigger(select);
}

export function initDropdowns(root = document) {
  if (!root) return;
  if (!observer) {
    observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.matches?.('select.select')) enhanceSelect(node);
          node.querySelectorAll?.('select.select').forEach((select) => enhanceSelect(select));
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }
  if (root.matches?.('select.select')) enhanceSelect(root);
  root.querySelectorAll?.('select.select').forEach((select) => enhanceSelect(select));
}
