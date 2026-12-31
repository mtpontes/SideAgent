// Helpers de UI da sidebar (DOM direto, sem framework).
import { parseMarkdown, parseInline } from '../core/markdown.js';

export const els = {
  chat: document.getElementById('chat'),
  input: document.getElementById('user-input'),
  sendBtn: document.getElementById('send-btn'),
  status: document.getElementById('status-text'),
  pageIndicator: document.getElementById('page-indicator'),
  refreshBtn: document.getElementById('refresh-context'),
  providerSelect: document.getElementById('provider-select'),
  modelSelect: document.getElementById('model-select'),
  themeSelect: document.getElementById('theme-select'),
  connectionIndicator: document.getElementById('connection-indicator'),
  rateLimitInfo: document.getElementById('rate-limit-info'),
  autoRefreshInput: document.getElementById('auto-refresh'),
  autoInterceptInput: document.getElementById('auto-intercept'),
  autoExecuteScriptsInput: document.getElementById('auto-execute-scripts'),
  autoSaveScriptsInput: document.getElementById('auto-save-scripts'),
  safeModeInput: document.getElementById('safe-mode'),
  actionsMenu: document.getElementById('actions-menu'),
  actionsMenuBtn: document.getElementById('actions-menu-btn'),
  elementPicker: document.getElementById('element-picker'),
  quickActionsConfig: document.getElementById('quick-actions-config'),
  devModeInput: document.getElementById('dev-mode'),
  devReloadBtn: document.getElementById('dev-reload'),
  elementPickToggle: document.getElementById('element-pick-toggle'),
  elementPickLabel: document.getElementById('element-pick-label'),
  elementPickState: document.getElementById('element-pick-state'),
  elementPickCount: document.getElementById('element-pick-count'),
  elementPickClear: document.getElementById('element-pick-clear'),
  elementList: document.getElementById('element-list'),
  contextMeter: document.getElementById('context-meter'),
  contextBudgetInput: document.getElementById('context-budget-enabled'),
  contextStatus: document.getElementById('context-status'),
  contextDiagnosticBtn: document.getElementById('context-diagnostic-btn'),
  contextDiagnosticOutput: document.getElementById('context-diagnostic-output'),
  contextModelInfo: document.getElementById('context-model-info'),
  contextOverrideWindow: document.getElementById('context-override-window'),
  contextOverrideOutput: document.getElementById('context-override-output'),
  contextOverrideInput: document.getElementById('context-override-input'),
  contextOverrideSave: document.getElementById('context-override-save'),
  contextOverrideRemove: document.getElementById('context-override-remove'),
  statusLine: document.getElementById('status-line'),
  typingDots: document.getElementById('typing-dots'),
  navChat: document.getElementById('nav-chat'),
  navScripts: document.getElementById('nav-scripts'),
  navSkills: document.getElementById('nav-skills'),
  navMcp: document.getElementById('nav-mcp'),
  navProviders: document.getElementById('nav-providers'),
  navConfig: document.getElementById('nav-config'),
  chatView: document.getElementById('chat-view'),
  chatListPanel: document.getElementById('chat-list-panel'),
  chatThreadPanel: document.getElementById('chat-thread-panel'),
  chatList: document.getElementById('chat-list'),
  chatListBanner: document.getElementById('chat-list-banner'),
  chatSearch: document.getElementById('chat-search'),
  showArchived: document.getElementById('show-archived'),
  newChatBtn: document.getElementById('new-chat-btn'),
  newChatThreadBtn: document.getElementById('new-chat-thread-btn'),
  chatListBtn: document.getElementById('chat-list-btn'),
  chatTitleBtn: document.getElementById('chat-title-btn'),
  chatTitle: document.getElementById('chat-title'),
  chatTitleInput: document.getElementById('chat-title-input'),
  importChatBtn: document.getElementById('import-chat-btn'),
  chatImportInput: document.getElementById('chat-import-input'),
  clearChatsBtn: document.getElementById('clear-chats-btn'),
  scriptsView: document.getElementById('scripts-view'),
  skillsView: document.getElementById('skills-view'),
  skillsRoot: document.getElementById('skills-root'),
  mcpView: document.getElementById('mcp-view'),
  mcpRoot: document.getElementById('mcp-root'),
  providersView: document.getElementById('providers-view'),
  providersRoot: document.getElementById('providers-root'),
  configView: document.getElementById('config-view'),
  capabilityStatus: document.getElementById('tool-capability-status'),
  capabilityTest: document.getElementById('tool-capability-test'),
  capabilityClear: document.getElementById('tool-capability-clear'),
  scriptsRoot: document.getElementById('scripts-root'),
  modalRoot: document.getElementById('modal-root'),
};

let activeConfirm = null;

function appendInline(parent, text) {
  for (const token of parseInline(text)) {
    if (token.type === 'code') {
      const code = document.createElement('code');
      code.className = 'md-inline-code';
      code.textContent = token.text;
      parent.appendChild(code);
    } else if (token.type === 'strong') {
      const strong = document.createElement('strong');
      appendInline(strong, token.text);
      parent.appendChild(strong);
    } else {
      parent.appendChild(document.createTextNode(token.text));
    }
  }
}

function renderAgentContent(container, content) {
  for (const block of parseMarkdown(content)) {
    if (block.type === 'code') {
      const pre = document.createElement('pre');
      pre.className = 'md-code';
      const code = document.createElement('code');
      code.textContent = block.code;
      pre.appendChild(code);
      container.appendChild(pre);
    } else {
      const div = document.createElement('div');
      div.className = 'md-text';
      appendInline(div, block.text);
      container.appendChild(div);
    }
  }
}

export function clearChat() {
  els.chat.innerHTML = '';
}

export function addMessage(role, content, extra) {
  const div = document.createElement('div');
  div.className = `message ${role}`;
  if (role === 'agent') renderAgentContent(div, content);
  else div.textContent = content;

  if (role === 'agent' && extra?.screenshot) {
    const img = document.createElement('img');
    img.className = 'screenshot';
    img.src = extra.screenshot;
    img.alt = 'Screenshot da pagina';
    div.appendChild(img);
  }

  els.chat.appendChild(div);
  els.chat.scrollTop = els.chat.scrollHeight;
}

// Fase 13.3: trilha de atividade — card colapsavel (fechado por padrao),
// apenas display; nada disso entra no historico salvo.
let activityCard = null;
export function resetActivity() {
  activityCard?.remove();
  activityCard = null;
}
export function addActivityEntry(text) {
  if (!activityCard || !activityCard.isConnected) {
    activityCard = document.createElement('details');
    activityCard.className = 'message activity';
    const summary = document.createElement('summary');
    summary.textContent = 'Atividade';
    const list = document.createElement('ul');
    activityCard.append(summary, list);
    els.chat.appendChild(activityCard);
  }
  const list = activityCard.querySelector('ul');
  const li = document.createElement('li');
  li.textContent = text;
  list.appendChild(li);
  els.chat.scrollTop = els.chat.scrollHeight;
}

export function setStatus(text) {
  const clean = text || '';
  els.status.textContent = clean;
  if (!els.statusLine) return;
  const hidden = !clean || clean === 'Pronto';
  els.statusLine.hidden = hidden;
  const typing = /^(Pensando|Parando|Carregando)/i.test(clean);
  els.statusLine.classList.toggle('is-typing', typing);
  if (els.typingDots) els.typingDots.hidden = !typing;
}

export function setProcessing(val) {
  els.input.disabled = val;
  // ponytail: durante o processamento o botao vira PARAR (icone alterna via CSS)
  els.sendBtn.title = val ? 'Parar' : 'Enviar';
  els.sendBtn.setAttribute('aria-label', val ? 'Parar' : 'Enviar');
  els.sendBtn.classList.toggle('btn-send-stop', Boolean(val));
}

export function populateProviders(providers) {
  els.providerSelect.innerHTML = '';
  for (const provider of providers) {
    const opt = document.createElement('option');
    opt.value = provider.id;
    opt.textContent = provider.label;
    els.providerSelect.appendChild(opt);
  }
}

export function populateModels(models) {
  els.modelSelect.innerHTML = '';
  for (const name of models) {
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = name;
    els.modelSelect.appendChild(opt);
  }
}

export function showModelMessage(text) {
  els.modelSelect.innerHTML = '';
  const opt = document.createElement('option');
  opt.value = '';
  opt.textContent = text;
  els.modelSelect.appendChild(opt);
}

const SCREENS = {
  chat: { button: els.navChat, view: els.chatView },
  scripts: { button: els.navScripts, view: els.scriptsView },
  skills: { button: els.navSkills, view: els.skillsView },
  mcp: { button: els.navMcp, view: els.mcpView },
  providers: { button: els.navProviders, view: els.providersView },
  config: { button: els.navConfig, view: els.configView },
};

export function switchScreen(name) {
  const active = SCREENS[name] ? name : 'chat';
  for (const [key, screen] of Object.entries(SCREENS)) {
    const on = key === active;
    screen.button.classList.toggle('active', on);
    if (on) screen.button.setAttribute('aria-current', 'page');
    else screen.button.removeAttribute('aria-current');
    screen.view.classList.toggle('active', on);
  }
}

export function cancelConfirm() {
  if (activeConfirm) activeConfirm.close(false);
}

export function confirmDialog({ title, message, confirmText = 'Confirmar', cancelText = 'Cancelar' }) {
  cancelConfirm();
  const previousFocus = document.activeElement;
  return new Promise((resolve) => {
    const root = els.modalRoot;
    root.innerHTML = '';
    root.classList.remove('hidden');

    const box = document.createElement('div');
    box.className = 'modal-box';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', title || 'Confirmar');

    const h = document.createElement('div');
    h.className = 'modal-title';
    h.textContent = title || 'Confirmar';

    const body = document.createElement('pre');
    body.className = 'modal-message';
    body.textContent = message || '';

    const actions = document.createElement('div');
    actions.className = 'modal-actions';

    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'btn-secondary';
    cancel.textContent = cancelText;

    const ok = document.createElement('button');
    ok.type = 'button';
    ok.className = 'btn-primary';
    ok.textContent = confirmText;

    let closed = false;
    const close = (result) => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKeyDown, true);
      root.removeEventListener('mousedown', onBackdrop);
      root.classList.add('hidden');
      root.innerHTML = '';
      activeConfirm = null;
      if (previousFocus && typeof previousFocus.focus === 'function') {
        try { previousFocus.focus(); } catch { /* ignore */ }
      }
      resolve(result);
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close(false);
        return;
      }
      if (e.key !== 'Tab') return;
      const focusables = [cancel, ok];
      const idx = focusables.indexOf(document.activeElement);
      if (e.shiftKey) {
        if (idx <= 0) {
          e.preventDefault();
          focusables[focusables.length - 1].focus();
        }
      } else if (idx === -1 || idx === focusables.length - 1) {
        e.preventDefault();
        focusables[0].focus();
      }
    };

    const onBackdrop = (e) => {
      if (e.target === root) close(false);
    };

    activeConfirm = { close };
    cancel.addEventListener('click', () => close(false));
    ok.addEventListener('click', () => close(true));
    document.addEventListener('keydown', onKeyDown, true);
    root.addEventListener('mousedown', onBackdrop);

    actions.append(cancel, ok);
    box.append(h, body, actions);
    root.appendChild(box);
    cancel.focus();
  });
}

export function diffDialog({ title, summary = '', diff = '' }) {
  cancelConfirm();
  const previousFocus = document.activeElement;
  return new Promise((resolve) => {
    const root = els.modalRoot;
    root.innerHTML = '';
    root.classList.remove('hidden');

    const box = document.createElement('div');
    box.className = 'modal-box modal-box-diff';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', title || 'Diff');

    const h = document.createElement('div');
    h.className = 'modal-title';
    h.textContent = title || 'Diff';

    const body = document.createElement('div');
    body.className = 'diff-body';
    if (summary) {
      const s = document.createElement('div');
      s.className = 'diff-summary';
      s.textContent = summary;
      body.appendChild(s);
    }
    for (const line of String(diff || '').split('\n')) {
      const row = document.createElement('div');
      row.className = line.startsWith('+') ? 'diff-line diff-add'
        : line.startsWith('-') ? 'diff-line diff-remove'
        : 'diff-line';
      row.textContent = line;
      body.appendChild(row);
    }

    const actions = document.createElement('div');
    actions.className = 'modal-actions';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn-primary';
    closeBtn.textContent = 'Fechar';

    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKeyDown, true);
      root.removeEventListener('mousedown', onBackdrop);
      root.classList.add('hidden');
      root.innerHTML = '';
      if (previousFocus && typeof previousFocus.focus === 'function') {
        try { previousFocus.focus(); } catch { /* ignore */ }
      }
      resolve();
    };
    const onKeyDown = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
    const onBackdrop = (e) => { if (e.target === root) close(); };

    closeBtn.addEventListener('click', close);
    document.addEventListener('keydown', onKeyDown, true);
    root.addEventListener('mousedown', onBackdrop);
    actions.appendChild(closeBtn);
    box.append(h, body, actions);
    root.appendChild(box);
    closeBtn.focus();
  });
}
