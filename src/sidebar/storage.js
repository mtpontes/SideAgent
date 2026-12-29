// Persistencia do chat em chrome.storage.local.
// ponytail: historico e texto puro — storage local simples em vez de IndexedDB.
import { STORAGE_KEYS } from '../shared/constants.js';
import { sanitizeHistory, trimHistory } from '../core/history.js';

export function saveChatHistory(messages) {
  chrome.storage.local.set({ [STORAGE_KEYS.CHAT_HISTORY]: trimHistory(messages) });
}

export async function loadChatHistory() {
  const data = await chrome.storage.local.get(STORAGE_KEYS.CHAT_HISTORY);
  const saved = data[STORAGE_KEYS.CHAT_HISTORY];
  if (!saved?.length) return [];
  return sanitizeHistory(saved);
}
