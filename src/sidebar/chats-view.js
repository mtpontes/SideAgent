// Tela de chats: lista/historico (busca, acoes, import/export) e cabecalho da conversa.
// Estado da subview (lista vs thread) vive no DOM deste modulo e e preservado ao trocar de rail.
import { els, confirmDialog, scrollChatToBottom } from './ui.js';
import { icon } from './icons.js';
import { LIMITS } from '../shared/constants.js';

const state = {
  chats: [],
  activeChatId: null,
  query: '',
  showArchived: false,
  editingId: null,
  editingTitle: '',
  busy: false,
  activeTitle: '',
  titleEditing: false,
  handlers: null,
};

let searchTimer = null;
let binded = false;

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'value') node.value = value;
    else if (key === 'checked') node.checked = Boolean(value);
    else if (key === 'disabled') node.disabled = Boolean(value);
    else if (key === 'placeholder') node.placeholder = value;
    else if (key === 'title') node.title = value;
    else if (key === 'type') node.type = value;
    else node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child == null) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

function formatDate(ts) {
  const n = Number(ts) || 0;
  if (!n) return '';
  try {
    return new Date(n).toLocaleString('pt-BR', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function actionButton(action, id, iconName, label, className = '') {
  const btn = el('button', {
    type: 'button',
    class: `btn-icon chat-action-btn${className ? ` ${className}` : ''}`,
    title: label,
    'aria-label': label,
    'data-action': action,
    'data-id': id,
    disabled: state.busy,
  });
  btn.appendChild(icon(iconName));
  return btn;
}

function renderList() {
  const listEl = els.chatList;
  if (!listEl) return;
  if (state.editingId && !state.chats.some((c) => c.id === state.editingId)) {
    state.editingId = null;
  }
  listEl.innerHTML = '';
  if (!state.chats.length) {
    const filtered = Boolean(state.query.trim());
    listEl.appendChild(el('div', { class: 'empty-state' },
      icon('chat'),
      el('div', { class: 'section-title', text: filtered ? 'Nenhum chat encontrado' : 'Nenhum chat' }),
      el('div', {
        class: 'muted',
        text: filtered
          ? 'Tente outro termo de busca.'
          : 'Clique em Novo chat para comecar uma conversa.',
      }),
    ));
    return;
  }

  for (const chat of state.chats) {
    const active = chat.id === state.activeChatId;
    const editing = state.editingId === chat.id;
    const card = el('div', {
      class: `chat-card${active ? ' is-active' : ''}${chat.pinned ? ' is-pinned' : ''}${chat.archived ? ' is-archived' : ''}`,
      'data-id': chat.id,
    });
    if (active) card.setAttribute('aria-current', 'true');

    if (editing) {
      const input = el('input', {
        class: 'text-input chat-rename-input',
        id: 'chat-rename-input',
        type: 'text',
        value: state.editingTitle,
        placeholder: 'Titulo do chat',
        'aria-label': 'Renomear chat',
        maxlength: String(LIMITS.MAX_CHAT_TITLE),
      });
      card.appendChild(el('div', { class: 'chat-card-main is-editing' }, input));
    } else {
      const main = el('button', {
        type: 'button',
        class: 'chat-card-main',
        title: 'Abrir chat',
        disabled: state.busy,
      },
        el('div', { class: 'chat-card-top' },
          el('span', { class: 'chat-card-title', text: chat.title }),
          active ? el('span', { class: 'badge', text: 'Aberto' }) : null,
          chat.pinned ? el('span', { class: 'badge', text: 'Fixado' }) : null,
          chat.archived ? el('span', { class: 'badge badge-muted', text: 'Arquivado' }) : null,
        ),
        el('div', { class: 'chat-card-preview', text: chat.preview || 'Sem mensagens' }),
        el('div', {
          class: 'chat-card-meta',
          text: [
            formatDate(chat.updatedAt),
            `${chat.messageCount || 0} ${chat.messageCount === 1 ? 'mensagem' : 'mensagens'}`,
          ].filter(Boolean).join(' · '),
        }),
      );
      main.dataset.action = 'open';
      main.dataset.id = chat.id;
      card.appendChild(main);
    }

    card.appendChild(el('div', { class: 'chat-card-actions' },
      actionButton('pin', chat.id, 'pin', chat.pinned ? 'Desafixar' : 'Fixar', chat.pinned ? 'is-on' : ''),
      actionButton('rename', chat.id, 'edit', 'Renomear'),
      actionButton('duplicate', chat.id, 'copy', 'Duplicar'),
      actionButton('archive', chat.id, 'archive', chat.archived ? 'Desarquivar' : 'Arquivar'),
      actionButton('export', chat.id, 'download', 'Exportar JSON'),
      actionButton('delete', chat.id, 'trash', 'Excluir', 'is-danger'),
    ));
    listEl.appendChild(card);
  }

  const renameInput = listEl.querySelector('#chat-rename-input');
  if (renameInput) {
    renameInput.focus();
    renameInput.select();
  }
}

function clearBanner() {
  if (!els.chatListBanner) return;
  els.chatListBanner.hidden = true;
  els.chatListBanner.textContent = '';
  els.chatListBanner.classList.remove('error');
}

export function setBanner(text, isError = false) {
  if (!els.chatListBanner) return;
  const clean = String(text || '');
  if (!clean) { clearBanner(); return; }
  els.chatListBanner.textContent = clean;
  els.chatListBanner.classList.toggle('error', Boolean(isError));
  els.chatListBanner.hidden = false;
}

function syncBusyControls() {
  if (els.newChatBtn) els.newChatBtn.disabled = state.busy;
  if (els.newChatThreadBtn) els.newChatThreadBtn.disabled = state.busy;
  if (els.chatTitleBtn) els.chatTitleBtn.disabled = state.busy || state.titleEditing;
  if (els.importChatBtn) els.importChatBtn.disabled = state.busy;
  if (els.clearChatsBtn) els.clearChatsBtn.disabled = state.busy;
  if (els.chatTitleInput) els.chatTitleInput.disabled = state.busy;
}

function startListRename(id) {
  if (state.busy) return;
  const chat = state.chats.find((c) => c.id === id);
  if (!chat) return;
  state.editingId = id;
  state.editingTitle = chat.title;
  renderList();
}

function commitListRename(id, rawValue) {
  if (state.editingId !== id) return;
  state.editingId = null;
  const value = String(rawValue || '').trim();
  const chat = state.chats.find((c) => c.id === id);
  renderList();
  if (!value || !chat || value === chat.title) return;
  state.handlers?.onRename(id, value);
}

function cancelListRename() {
  state.editingId = null;
  renderList();
}

function startTitleEdit() {
  if (state.busy || state.titleEditing) return;
  state.titleEditing = true;
  els.chatTitleInput.value = state.activeTitle;
  els.chatTitleBtn.hidden = true;
  els.chatTitleInput.hidden = false;
  syncBusyControls();
  els.chatTitleInput.focus();
  els.chatTitleInput.select();
}

function finishTitleEdit(commit) {
  if (!state.titleEditing) return;
  const value = els.chatTitleInput.value;
  state.titleEditing = false;
  els.chatTitleInput.hidden = true;
  els.chatTitleBtn.hidden = false;
  syncBusyControls();
  if (!commit) return;
  const clean = String(value || '').trim();
  if (!clean || clean === state.activeTitle) return;
  state.handlers?.onRenameActive(clean);
}

export function getFilters() {
  return {
    query: els.chatSearch?.value || '',
    showArchived: Boolean(els.showArchived?.checked),
  };
}

export function setChatList(chats, activeChatId) {
  state.chats = Array.isArray(chats) ? chats : [];
  state.activeChatId = activeChatId || null;
  renderList();
}

export function setActiveTitle(title) {
  state.activeTitle = String(title || 'Novo chat');
  if (!state.titleEditing) els.chatTitle.textContent = state.activeTitle;
}

export function setBusy(busy) {
  state.busy = Boolean(busy);
  if (state.busy && state.editingId) state.editingId = null;
  if (state.busy && state.titleEditing) finishTitleEdit(false);
  syncBusyControls();
  renderList();
}

export function showList() {
  els.chatListPanel.hidden = false;
  els.chatThreadPanel.hidden = true;
  clearBanner();
  state.handlers?.onFilterChange();
}

export function showThread() {
  els.chatListPanel.hidden = true;
  els.chatThreadPanel.hidden = false;
  clearBanner();
  if (state.titleEditing) finishTitleEdit(false);
  // Render feito com o painel oculto nao rola (scrollHeight=0); rola apos visivel.
  scrollChatToBottom();
}

export function isShowingList() {
  return !els.chatListPanel.hidden;
}

export function initChatsView(handlers) {
  state.handlers = handlers;
  if (binded) return;
  binded = true;

  els.newChatBtn.addEventListener('click', () => {
    if (!state.busy) state.handlers.onCreate();
  });
  els.newChatThreadBtn.addEventListener('click', () => {
    if (!state.busy) state.handlers.onCreate();
  });
  els.chatListBtn.addEventListener('click', () => showList());
  els.chatTitleBtn.addEventListener('click', startTitleEdit);

  els.chatTitleInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      finishTitleEdit(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      finishTitleEdit(false);
    }
  });
  els.chatTitleInput.addEventListener('blur', () => finishTitleEdit(true));

  els.chatSearch.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.query = els.chatSearch.value;
      state.handlers?.onFilterChange();
    }, 180);
  });
  els.showArchived.addEventListener('change', () => {
    state.showArchived = els.showArchived.checked;
    state.handlers?.onFilterChange();
  });

  els.importChatBtn.addEventListener('click', () => {
    if (!state.busy) els.chatImportInput.click();
  });
  els.chatImportInput.addEventListener('change', () => {
    const file = els.chatImportInput.files?.[0];
    els.chatImportInput.value = '';
    if (file) state.handlers?.onImportFile(file);
  });
  els.clearChatsBtn.addEventListener('click', async () => {
    if (state.busy) return;
    const ok = await confirmDialog({
      title: 'Limpar todos os chats',
      message: 'Apagar todas as conversas salvas? Esta acao nao pode ser desfeita.',
      confirmText: 'Limpar tudo',
    });
    if (ok) state.handlers?.onClearAll();
  });

  els.chatList.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn || state.busy) return;
    const { action, id } = btn.dataset;
    const chat = state.chats.find((c) => c.id === id);
    if (!chat) return;
    if (action === 'open') state.handlers?.onOpen(id);
    else if (action === 'pin') state.handlers?.onPin(id, !chat.pinned);
    else if (action === 'rename') startListRename(id);
    else if (action === 'duplicate') state.handlers?.onDuplicate(id);
    else if (action === 'archive') state.handlers?.onArchive(id, !chat.archived);
    else if (action === 'export') state.handlers?.onExport(id);
    else if (action === 'delete') {
      confirmDialog({
        title: 'Excluir chat',
        message: `Excluir "${chat.title}"? As mensagens serao apagadas.`,
        confirmText: 'Excluir',
      }).then((ok) => {
        if (ok) state.handlers?.onDelete(id);
      });
    }
  });

  els.chatList.addEventListener('keydown', (e) => {
    if (e.target.id !== 'chat-rename-input') return;
    const id = state.editingId;
    if (e.key === 'Enter') {
      e.preventDefault();
      commitListRename(id, e.target.value);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelListRename();
    }
  });
  els.chatList.addEventListener('focusout', (e) => {
    if (e.target.id !== 'chat-rename-input') return;
    const id = state.editingId;
    if (id) commitListRename(id, e.target.value);
  });

  state.query = els.chatSearch.value;
  state.showArchived = Boolean(els.showArchived.checked);
  syncBusyControls();
}
