// Helpers puros para chats: titulos, preview, ordenacao/busca, indice e export/import.
// Sem chrome.storage nem DOM: o store em sidebar/storage.js e a UI ficam nas bordas.
import { LIMITS, PAGE_CONTEXT_PREFIX } from '../shared/constants.js';
import { sanitizeHistory, trimHistory } from './history.js';

export const DEFAULT_CHAT_TITLE = 'Novo chat';
export const LEGACY_CHAT_TITLE = 'Conversa';

function collapseWhitespace(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function truncate(value, max) {
  if (value.length <= max) return value;
  return `${value.slice(0, Math.max(1, max - 3)).trimEnd()}...`;
}

export function normalizeTitle(value, fallback = DEFAULT_CHAT_TITLE) {
  const clean = collapseWhitespace(value);
  if (!clean) return fallback;
  return clean.slice(0, LIMITS.MAX_CHAT_TITLE);
}

export function titleFromText(text, max = 48) {
  const clean = collapseWhitespace(text);
  if (!clean) return '';
  return truncate(clean, max);
}

export function titleFromMessages(messages) {
  if (!Array.isArray(messages)) return DEFAULT_CHAT_TITLE;
  for (const msg of messages) {
    if (msg?.role !== 'user' || typeof msg.content !== 'string') continue;
    const title = titleFromText(msg.content);
    if (title) return title;
  }
  return DEFAULT_CHAT_TITLE;
}

export function previewFromMessages(messages) {
  if (!Array.isArray(messages)) return '';
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!msg || (msg.role !== 'user' && msg.role !== 'assistant')) continue;
    if (typeof msg.content !== 'string') continue;
    const text = collapseWhitespace(msg.content);
    if (!text) continue;
    return truncate(text, LIMITS.MAX_CHAT_PREVIEW);
  }
  return '';
}

export function normalizeSearchText(value) {
  return collapseWhitespace(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function entryMatchesQuery(entry, query) {
  const q = normalizeSearchText(query);
  if (!q) return true;
  return normalizeSearchText(`${entry?.title || ''} ${entry?.preview || ''}`).includes(q);
}

export function chatMatchesQuery(messages, query) {
  const q = normalizeSearchText(query);
  if (!q) return true;
  if (!Array.isArray(messages)) return false;
  return messages.some((msg) => (
    (msg?.role === 'user' || msg?.role === 'assistant')
    && typeof msg.content === 'string'
    && normalizeSearchText(msg.content).includes(q)
  ));
}

export function sortChatEntries(entries) {
  return (Array.isArray(entries) ? entries : []).slice().sort((a, b) => (
    (Number(Boolean(b?.pinned)) - Number(Boolean(a?.pinned)))
    || ((Number(b?.updatedAt) || 0) - (Number(a?.updatedAt) || 0))
  ));
}

export function metaFromChat(chat) {
  const messages = Array.isArray(chat.messages) ? chat.messages : [];
  const visibleCount = messages.filter((msg) => (
    msg?.role === 'user'
    || (msg?.role === 'assistant' && typeof msg.content === 'string' && msg.content.trim())
  )).length;
  return {
    id: chat.id,
    title: normalizeTitle(chat.title),
    createdAt: Number(chat.createdAt) || 0,
    updatedAt: Number(chat.updatedAt) || 0,
    pinned: Boolean(chat.pinned),
    archived: Boolean(chat.archived),
    messageCount: visibleCount,
    preview: previewFromMessages(messages),
  };
}

export function normalizeMeta(meta, fallbackId = '') {
  const id = String(meta?.id || fallbackId || '');
  return {
    id,
    title: normalizeTitle(meta?.title),
    createdAt: Number(meta?.createdAt) || 0,
    updatedAt: Number(meta?.updatedAt) || 0,
    pinned: Boolean(meta?.pinned),
    archived: Boolean(meta?.archived),
    messageCount: Number.isFinite(Number(meta?.messageCount)) ? Math.max(0, Math.trunc(Number(meta.messageCount))) : 0,
    preview: truncate(collapseWhitespace(meta?.preview), LIMITS.MAX_CHAT_PREVIEW),
  };
}

export function normalizeIndex(raw) {
  const index = { version: 1, activeChatId: null, order: [], entries: {} };
  if (!raw || typeof raw !== 'object') return index;
  const sourceEntries = raw.entries && typeof raw.entries === 'object' ? raw.entries : {};
  for (const [id, meta] of Object.entries(sourceEntries)) {
    if (!id || !meta || typeof meta !== 'object') continue;
    index.entries[id] = normalizeMeta({ ...meta, id });
  }
  const rawOrder = Array.isArray(raw.order) ? raw.order : [];
  for (const id of rawOrder) {
    if (index.entries[id] && !index.order.includes(id)) index.order.push(id);
  }
  for (const id of Object.keys(index.entries)) {
    if (!index.order.includes(id)) index.order.push(id);
  }
  if (typeof raw.activeChatId === 'string' && index.entries[raw.activeChatId]) {
    index.activeChatId = raw.activeChatId;
  } else {
    const sorted = sortChatEntries(Object.values(index.entries));
    const first = sorted.find((entry) => !entry.archived) || sorted[0];
    index.activeChatId = first ? first.id : null;
  }
  return index;
}

export function normalizeChatRecord(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null;
  return {
    id: raw.id,
    title: normalizeTitle(raw.title),
    createdAt: Number(raw.createdAt) || 0,
    updatedAt: Number(raw.updatedAt) || 0,
    pinned: Boolean(raw.pinned),
    archived: Boolean(raw.archived),
    messages: Array.isArray(raw.messages)
      ? raw.messages.filter((msg) => msg && typeof msg === 'object')
      : [],
  };
}

export function nextAutoTitle(currentTitle, messages) {
  if (normalizeTitle(currentTitle) !== DEFAULT_CHAT_TITLE) return normalizeTitle(currentTitle);
  if (!Array.isArray(messages)) return normalizeTitle(currentTitle);
  const firstUser = messages.find((msg) => msg?.role === 'user' && typeof msg.content === 'string' && msg.content.trim());
  if (!firstUser) return normalizeTitle(currentTitle);
  return titleFromText(firstUser.content, 60) || DEFAULT_CHAT_TITLE;
}

function conversationOnly(messages) {
  return (Array.isArray(messages) ? messages : []).filter((msg) => (
    msg && typeof msg === 'object' && msg.role !== 'system'
  ));
}

export function stripPageContext(messages) {
  return (Array.isArray(messages) ? messages : []).filter((msg) => !(
    msg?.role === 'system'
    && typeof msg.content === 'string'
    && msg.content.startsWith(PAGE_CONTEXT_PREFIX)
  ));
}

export function buildChatExport(chat) {
  const messages = trimHistory(sanitizeHistory(conversationOnly(chat?.messages)));
  return {
    version: 1,
    exportedAt: Date.now(),
    chat: {
      title: normalizeTitle(chat?.title),
      messages,
    },
  };
}

export function parseChatImportText(jsonText) {
  if (typeof jsonText !== 'string' || !jsonText.trim()) {
    throw new Error('Arquivo de chat vazio');
  }
  const bytes = new TextEncoder().encode(jsonText).length;
  if (bytes > LIMITS.MAX_CHAT_IMPORT_BYTES) {
    throw new Error('Arquivo de chat muito grande');
  }
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('JSON invalido');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Arquivo de chat invalido');
  }
  const source = parsed.chat && typeof parsed.chat === 'object' ? parsed.chat : parsed;
  if (!Array.isArray(source.messages)) {
    throw new Error('Chat invalido: messages ausente');
  }
  const messages = [];
  for (const item of source.messages) {
    if (!item || typeof item !== 'object') continue;
    if (item.role !== 'user' && item.role !== 'assistant' && item.role !== 'tool') continue;
    const msg = {
      role: item.role,
      content: typeof item.content === 'string' ? item.content : (item.content == null ? '' : String(item.content)),
    };
    if (item.role === 'assistant' && Array.isArray(item.tool_calls)) msg.tool_calls = item.tool_calls;
    if (item.role === 'tool' && typeof item.tool_call_id === 'string') msg.tool_call_id = item.tool_call_id;
    messages.push(msg);
  }
  const clean = trimHistory(sanitizeHistory(messages));
  const rawTitle = typeof source.title === 'string' && source.title.trim()
    ? source.title
    : titleFromMessages(clean);
  return {
    title: normalizeTitle(rawTitle),
    messages: clean,
  };
}
