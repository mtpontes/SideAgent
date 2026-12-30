// Store de chats em chrome.storage.local: indice leve + um registro por chat.
// Escritas serializadas (fila + Web Locks quando disponivel) e migracao do chatHistory legado.
import { LIMITS, STORAGE_KEYS } from '../shared/constants.js';
import { sanitizeHistory, trimHistory } from '../core/history.js';
import {
  DEFAULT_CHAT_TITLE,
  LEGACY_CHAT_TITLE,
  normalizeTitle,
  normalizeIndex,
  normalizeChatRecord,
  metaFromChat,
  nextAutoTitle,
  sortChatEntries,
  entryMatchesQuery,
  chatMatchesQuery,
  buildChatExport,
} from '../core/chats.js';

const INDEX_KEY = STORAGE_KEYS.CHAT_INDEX;
const LEGACY_KEY = STORAGE_KEYS.CHAT_HISTORY;
const CHAT_PREFIX = 'chat:';
const LOCK_NAME = 'sideagent-chat-store';

function chatKey(id) {
  return `${CHAT_PREFIX}${id}`;
}

function makeId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

let queue = Promise.resolve();

function withLock(fn) {
  const run = async () => {
    if (typeof navigator !== 'undefined' && navigator.locks?.request) {
      return navigator.locks.request(LOCK_NAME, fn);
    }
    return fn();
  };
  const p = queue.then(run, run);
  queue = p.catch(() => {});
  return p;
}

async function readIndex() {
  const data = await chrome.storage.local.get(INDEX_KEY);
  return normalizeIndex(data[INDEX_KEY]);
}

async function writeIndex(index) {
  await chrome.storage.local.set({ [INDEX_KEY]: index });
}

async function readChatRaw(id) {
  const key = chatKey(id);
  const data = await chrome.storage.local.get(key);
  return normalizeChatRecord(data[key]);
}

async function writeChat(chat) {
  await chrome.storage.local.set({ [chatKey(chat.id)]: chat });
}

async function removeChatKeys(ids) {
  if (!ids.length) return;
  await chrome.storage.local.remove(ids.map(chatKey));
}

function sanitizedChat(record) {
  return { ...record, messages: sanitizeHistory(record.messages) };
}

function upsertMeta(index, chat) {
  index.entries[chat.id] = metaFromChat(chat);
  if (!index.order.includes(chat.id)) index.order.unshift(chat.id);
}

function pruneEntries(index, keepId) {
  const removeIds = [];
  if (Object.keys(index.entries).length <= LIMITS.MAX_CHATS) return removeIds;
  const candidates = Object.values(index.entries)
    .filter((entry) => entry.id !== keepId)
    .sort((a, b) => (Number(a.updatedAt) || 0) - (Number(b.updatedAt) || 0));
  const ordered = candidates.filter((entry) => !entry.pinned).concat(candidates.filter((entry) => entry.pinned));
  for (const entry of ordered) {
    if (Object.keys(index.entries).length - removeIds.length <= LIMITS.MAX_CHATS) break;
    removeIds.push(entry.id);
  }
  for (const id of removeIds) {
    delete index.entries[id];
    index.order = index.order.filter((item) => item !== id);
  }
  return removeIds;
}

async function ensureIndexLocked() {
  const data = await chrome.storage.local.get([INDEX_KEY, LEGACY_KEY]);
  const rawIndex = data[INDEX_KEY];
  const hasIndex = Boolean(rawIndex) && typeof rawIndex === 'object' && !Array.isArray(rawIndex);
  const index = normalizeIndex(rawIndex);

  if (!hasIndex) {
    const legacy = Array.isArray(data[LEGACY_KEY]) ? sanitizeHistory(data[LEGACY_KEY]) : [];
    if (legacy.length) {
      const now = Date.now();
      const chat = {
        id: makeId(),
        title: LEGACY_CHAT_TITLE,
        createdAt: now,
        updatedAt: now,
        pinned: false,
        archived: false,
        messages: trimHistory(legacy),
      };
      await writeChat(chat);
      index.entries[chat.id] = metaFromChat(chat);
      index.order = [chat.id];
      index.activeChatId = chat.id;
      await writeIndex(index);
      await chrome.storage.local.remove(LEGACY_KEY);
      return index;
    }
    if (data[LEGACY_KEY] != null) {
      await chrome.storage.local.remove(LEGACY_KEY);
    }
    return index;
  }

  // Se a indexacao ja existe, o legado e apenas resto de uma migracao concluida.
  if (data[LEGACY_KEY] != null && index.order.length > 0) {
    await chrome.storage.local.remove(LEGACY_KEY);
  }
  return index;
}

async function createChatLocked(index, { title = DEFAULT_CHAT_TITLE, messages = [], now = Date.now() } = {}) {
  const chat = {
    id: makeId(),
    title: normalizeTitle(title),
    createdAt: now,
    updatedAt: now,
    pinned: false,
    archived: false,
    messages: trimHistory(Array.isArray(messages) ? messages : []),
  };
  await writeChat(chat);
  upsertMeta(index, chat);
  index.activeChatId = chat.id;
  const removed = pruneEntries(index, chat.id);
  await removeChatKeys(removed);
  await writeIndex(index);
  return chat;
}

async function ensureActiveChatLocked(index, preferId = index.activeChatId) {
  let chat = preferId ? await readChatRaw(preferId) : null;

  if (!chat) {
    const orderedEntries = index.order.map((id) => index.entries[id]).filter(Boolean);
    const candidates = sortChatEntries(orderedEntries);
    for (const candidate of candidates) {
      const record = await readChatRaw(candidate.id);
      if (record) {
        chat = record;
        break;
      }
    }
  }

  if (!chat) {
    index.entries = {};
    index.order = [];
    index.activeChatId = null;
    return createChatLocked(index, { title: DEFAULT_CHAT_TITLE, messages: [] });
  }

  let changed = index.activeChatId !== chat.id;
  index.activeChatId = chat.id;
  if (!index.entries[chat.id]) {
    index.entries[chat.id] = metaFromChat(chat);
    if (!index.order.includes(chat.id)) index.order.unshift(chat.id);
    changed = true;
  }
  if (changed) await writeIndex(index);
  return chat;
}

export async function initializeChatStore() {
  return withLock(async () => {
    const index = await ensureIndexLocked();
    const chat = await ensureActiveChatLocked(index);
    return { index, activeChat: sanitizedChat(chat) };
  });
}

export async function listChats({ query = '', showArchived = false } = {}) {
  const index = await readIndex();
  let entries = Object.values(index.entries);
  if (!showArchived) entries = entries.filter((entry) => !entry.archived);
  const q = String(query || '').trim();
  if (q) {
    const matched = new Set(entries.filter((entry) => entryMatchesQuery(entry, q)).map((entry) => entry.id));
    const remaining = entries.filter((entry) => !matched.has(entry.id));
    if (remaining.length) {
      const data = await chrome.storage.local.get(remaining.map((entry) => chatKey(entry.id)));
      for (const entry of remaining) {
        const record = normalizeChatRecord(data[chatKey(entry.id)]);
        if (record && chatMatchesQuery(record.messages, q)) matched.add(entry.id);
      }
    }
    entries = entries.filter((entry) => matched.has(entry.id));
  }
  return { chats: sortChatEntries(entries), activeChatId: index.activeChatId };
}

export async function getChat(id) {
  return withLock(async () => {
    const record = await readChatRaw(String(id));
    return record ? sanitizedChat(record) : null;
  });
}

export async function createChat({ title = DEFAULT_CHAT_TITLE, messages = [] } = {}) {
  return withLock(async () => {
    const index = await ensureIndexLocked();
    const chat = await createChatLocked(index, { title, messages });
    return sanitizedChat(chat);
  });
}

export async function saveChatMessages(id, messages) {
  return withLock(async () => {
    const index = await ensureIndexLocked();
    const existing = await readChatRaw(String(id));
    if (!existing) return null;
    const trimmed = trimHistory(Array.isArray(messages) ? messages : []);
    const record = {
      ...existing,
      title: nextAutoTitle(existing.title, trimmed),
      messages: trimmed,
      updatedAt: Date.now(),
    };
    await writeChat(record);
    upsertMeta(index, record);
    await writeIndex(index);
    return record;
  });
}

export async function renameChat(id, title) {
  return withLock(async () => {
    const index = await ensureIndexLocked();
    const existing = await readChatRaw(String(id));
    if (!existing) return null;
    const record = { ...existing, title: normalizeTitle(title) };
    await writeChat(record);
    upsertMeta(index, record);
    await writeIndex(index);
    return record;
  });
}

export async function setChatPinned(id, pinned) {
  return withLock(async () => {
    const index = await ensureIndexLocked();
    const existing = await readChatRaw(String(id));
    if (!existing) return null;
    const record = { ...existing, pinned: Boolean(pinned) };
    await writeChat(record);
    upsertMeta(index, record);
    await writeIndex(index);
    return record;
  });
}

export async function setChatArchived(id, archived) {
  return withLock(async () => {
    const index = await ensureIndexLocked();
    const existing = await readChatRaw(String(id));
    if (!existing) return null;
    const record = { ...existing, archived: Boolean(archived) };
    await writeChat(record);
    upsertMeta(index, record);
    await writeIndex(index);
    return record;
  });
}

export async function duplicateChat(id) {
  return withLock(async () => {
    const index = await ensureIndexLocked();
    const source = await readChatRaw(String(id));
    if (!source) return null;
    const now = Date.now();
    const copy = {
      ...source,
      id: makeId(),
      title: normalizeTitle(`${source.title} (copia)`),
      createdAt: now,
      updatedAt: now,
      pinned: false,
      archived: false,
      messages: structuredClone(source.messages || []),
    };
    await writeChat(copy);
    upsertMeta(index, copy);
    index.activeChatId = copy.id;
    const removed = pruneEntries(index, copy.id);
    await removeChatKeys(removed);
    await writeIndex(index);
    return sanitizedChat(copy);
  });
}

export async function deleteChat(id) {
  return withLock(async () => {
    const targetId = String(id);
    const index = await ensureIndexLocked();
    if (!index.entries[targetId]) {
      const active = await ensureActiveChatLocked(index);
      return { activeChatId: index.activeChatId, activeChat: sanitizedChat(active), deletedId: null };
    }
    const wasActive = index.activeChatId === targetId;
    delete index.entries[targetId];
    index.order = index.order.filter((item) => item !== targetId);
    await chrome.storage.local.remove(chatKey(targetId));
    if (wasActive) index.activeChatId = null;

    if (!wasActive && index.activeChatId && index.entries[index.activeChatId]) {
      await writeIndex(index);
      const active = await readChatRaw(index.activeChatId);
      return {
        activeChatId: index.activeChatId,
        activeChat: active ? sanitizedChat(active) : null,
        deletedId: targetId,
      };
    }

    const active = await ensureActiveChatLocked(index, index.activeChatId);
    return { activeChatId: index.activeChatId, activeChat: sanitizedChat(active), deletedId: targetId };
  });
}

export async function clearAllChats() {
  return withLock(async () => {
    const index = await ensureIndexLocked();
    const keys = Object.values(index.entries).map((entry) => chatKey(entry.id));
    if (keys.length) await chrome.storage.local.remove(keys);
    index.entries = {};
    index.order = [];
    index.activeChatId = null;
    const chat = await createChatLocked(index, { title: DEFAULT_CHAT_TITLE, messages: [] });
    return sanitizedChat(chat);
  });
}

export async function setActiveChat(id) {
  return withLock(async () => {
    const targetId = String(id);
    const index = await ensureIndexLocked();
    const record = await readChatRaw(targetId);
    if (!record) return null;
    index.activeChatId = targetId;
    await writeIndex(index);
    return sanitizedChat(record);
  });
}

export async function exportChat(id) {
  const record = await readChatRaw(String(id));
  if (!record) return null;
  return buildChatExport(record);
}

export function onChatIndexChanged(callback) {
  if (!chrome?.storage?.onChanged) return () => {};
  const listener = (changes, area) => {
    if (area !== 'local') return;
    const change = changes?.[INDEX_KEY];
    if (!change) return;
    const index = normalizeIndex(change.newValue);
    try {
      callback({ activeChatId: index.activeChatId, entries: index.entries });
    } catch (e) {
      console.error('Erro no listener de chats:', e);
    }
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
