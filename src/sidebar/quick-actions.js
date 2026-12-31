// Quick actions da Fase 13.1: menu vertical acima do composer (preenchem o
// input sem enviar) e gerenciamento em Config (checkbox + subir/descer).
import { els } from './ui.js';
import { icon } from './icons.js';
import { listSkills } from './skills-store.js';
import {
  BUILTIN_QUICK_ACTIONS,
  normalizeQuickActionsState,
  resolveQuickActions,
  moveQuickAction,
  toggleQuickActionHidden,
  skillQuickActionId,
} from '../core/quick-actions.js';

export const QUICK_ACTIONS_KEY = 'ui:quickActions';

let state = normalizeQuickActionsState(null);
let bound = false;

async function loadState() {
  try {
    const data = await chrome.storage.local.get(QUICK_ACTIONS_KEY);
    state = normalizeQuickActionsState(data[QUICK_ACTIONS_KEY]);
  } catch { /* default */ }
  return state;
}

async function saveState() {
  try { await chrome.storage.local.set({ [QUICK_ACTIONS_KEY]: state }); } catch { /* ignore */ }
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'type') node.type = value;
    else node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child == null) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

async function allActions() {
  let skills = [];
  try { skills = await listSkills(); } catch { /* sem skills */ }
  const all = [...BUILTIN_QUICK_ACTIONS.map((a) => ({ ...a, kind: 'builtin' }))];
  for (const skill of skills) {
    if (skill && skill.enabled !== false && skill.quickAction) {
      all.push({ id: skillQuickActionId(skill), label: skill.name, kind: 'skill' });
    }
  }
  return all;
}

function closeActionsMenu() {
  if (els.actionsMenu) els.actionsMenu.hidden = true;
  if (els.actionsMenuBtn) els.actionsMenuBtn.setAttribute('aria-expanded', 'false');
}

function closeQuickMenu(returnFocus = false) {
  if (els.quickActionsMenu) els.quickActionsMenu.hidden = true;
  if (els.quickActionsBtn) {
    els.quickActionsBtn.setAttribute('aria-expanded', 'false');
    if (returnFocus) els.quickActionsBtn.focus();
  }
}

function applyQuickAction(action) {
  if (!els.input || !action) return;
  els.input.value = action.prompt;
  els.input.style.height = 'auto';
  els.input.style.height = Math.min(els.input.scrollHeight, 120) + 'px';
  els.input.focus();
}

export async function renderQuickMenu() {
  const menu = els.quickActionsMenu;
  if (!menu) return;
  await loadState();
  const visible = resolveQuickActions(state, await listSkills().catch(() => []));
  menu.innerHTML = '';
  const picking = els.elementPickToggle?.getAttribute('aria-pressed') === 'true';
  const pick = el('button', {
    type: 'button',
    class: 'actions-menu-item quick-menu-item',
    role: 'menuitem',
  });
  pick.append(icon('target'), el('span', { text: picking ? 'Parar selecao' : 'Selecionar elementos' }));
  pick.addEventListener('click', () => {
    closeQuickMenu();
    els.elementPickToggle?.click();
  });
  menu.appendChild(pick);
  if (!visible.length) {
    menu.appendChild(el('div', { class: 'quick-menu-empty', text: 'Nenhuma quick action visivel' }));
    return;
  }
  for (const action of visible) {
    const item = el('button', {
      type: 'button',
      class: 'actions-menu-item quick-menu-item',
      role: 'menuitem',
      title: action.prompt,
    });
    item.append(icon('sparkles'), el('span', { text: action.label }));
    item.addEventListener('click', () => {
      applyQuickAction(action);
      closeQuickMenu();
      closeActionsMenu();
    });
    menu.appendChild(item);
  }
}

export async function renderQuickActions() {
  const root = els.actionsMenu;
  if (!root) return;
  await loadState();
  const visible = resolveQuickActions(state, await listSkills().catch(() => []));
  root.innerHTML = '';
  const picking = els.elementPickToggle?.getAttribute('aria-pressed') === 'true';
  const pick = el('button', { type: 'button', class: 'actions-menu-item', role: 'menuitem', text: picking ? 'Parar selecao' : 'Selecionar elementos' });
  pick.addEventListener('click', () => {
    closeActionsMenu();
    els.elementPickToggle?.click();
  });
  root.appendChild(pick);
  for (const action of visible) {
    const item = el('button', { type: 'button', class: 'actions-menu-item', role: 'menuitem', title: action.prompt }, action.label);
    item.addEventListener('click', () => {
      applyQuickAction(action);
      closeActionsMenu();
    });
    root.appendChild(item);
  }
}

export async function renderQuickActionsConfig() {
  const root = els.quickActionsConfig;
  if (!root) return;
  await loadState();
  const actions = await allActions();
  // garante ids de skills na ordem persistida
  for (const action of actions) {
    if (!state.order.includes(action.id)) state.order.push(action.id);
  }
  root.innerHTML = '';
  for (const action of actions) {
    const visible = !state.hidden.includes(action.id);
    const row = el('div', { class: 'settings-row quick-action-row' });
    const check = el('input', { type: 'checkbox', class: 'switch-input' });
    check.checked = visible;
    check.setAttribute('aria-label', `Mostrar quick action ${action.label}`);
    check.addEventListener('change', async () => {
      state = toggleQuickActionHidden(state, action.id);
      await saveState();
      await renderQuickActions();
    });
    const up = el('button', { type: 'button', class: 'btn-ghost btn-small', text: 'Subir', 'aria-label': `Subir ${action.label}` });
    const down = el('button', { type: 'button', class: 'btn-ghost btn-small', text: 'Descer', 'aria-label': `Descer ${action.label}` });
    for (const [btn, dir] of [[up, 'up'], [down, 'down']]) {
      btn.addEventListener('click', async () => {
        state = moveQuickAction(state, action.id, dir);
        await saveState();
        await renderQuickActions();
        await renderQuickActionsConfig();
      });
    }
    row.append(check, el('span', { text: action.label }), up, down);
    root.appendChild(row);
  }
}

export function initQuickActions() {
  if (bound) return;
  bound = true;
  if (els.actionsMenuBtn) {
    els.actionsMenuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const menu = els.actionsMenu;
      if (!menu) return;
      const opening = menu.hidden;
      menu.hidden = !opening;
      els.actionsMenuBtn.setAttribute('aria-expanded', String(opening));
      if (opening) {
        closeQuickMenu();
        void renderQuickActions();
      }
    });
    document.addEventListener('click', (e) => {
      if (els.actionsMenu && !els.actionsMenu.hidden && !els.actionsMenu.contains(e.target) && e.target !== els.actionsMenuBtn) closeActionsMenu();
      if (els.quickActionsMenu && !els.quickActionsMenu.hidden && !els.quickActionsMenu.contains(e.target) && !els.quickActionsBtn?.contains(e.target)) closeQuickMenu();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (els.modalRoot && !els.modalRoot.classList.contains('hidden')) return;
      if (els.quickActionsMenu && !els.quickActionsMenu.hidden) {
        closeQuickMenu(true);
        return;
      }
      if (els.actionsMenu && !els.actionsMenu.hidden) closeActionsMenu();
    });
  }
  if (els.quickActionsBtn && els.quickActionsMenu) {
    els.quickActionsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const menu = els.quickActionsMenu;
      const opening = menu.hidden;
      menu.hidden = !opening;
      els.quickActionsBtn.setAttribute('aria-expanded', String(opening));
      if (opening) {
        closeActionsMenu();
        void renderQuickMenu();
      }
    });
  }
  void renderQuickActions();
}
