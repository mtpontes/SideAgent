// Cache em memoria de resultados de tools de leitura (Fase 14.2).
// Sem persistencia: chave = tabId + tool + assinatura canonica dos args.
// Mutacoes de pagina invalidam a aba; erros nunca sao cacheados.
export const CACHEABLE_TOOLS = new Set([
  'get_page_context',
  'extract_text',
  'extract_links',
  'extract_table',
  'get_selected_elements',
]);

export const MUTATING_TOOLS = new Set([
  'click', 'type', 'execute_script', 'select_option', 'press_key', 'hover', 'scroll',
  'undo_last_action',
  'create_script', 'update_script', 'delete_script', 'toggle_script', 'apply_update',
]);

// Serializa com ordem de chaves estavel (recursivo), para assinatura independente
// da ordem de insercao dos argumentos.
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

export function toolCacheKey(toolCall) {
  const name = toolCall?.function?.name;
  let args = toolCall?.function?.arguments;
  if (typeof args === 'string') {
    try { args = JSON.parse(args); } catch { args = null; }
  }
  return `${name}:${stableStringify(args ?? {})}`;
}

export function createToolCache({ ttlMs = 15000, now = () => Date.now() } = {}) {
  const entries = new Map(); // tabKey -> Map(key -> { result, expiresAt })
  const tabKey = (tabId) => String(tabId ?? 'active');

  return {
    get(toolCall, tabId) {
      const bucket = entries.get(tabKey(tabId));
      if (!bucket) return undefined;
      const entry = bucket.get(toolCacheKey(toolCall));
      if (!entry) return undefined;
      if (now() >= entry.expiresAt) {
        bucket.delete(toolCacheKey(toolCall));
        return undefined;
      }
      return entry.result;
    },
    set(toolCall, tabId, result) {
      const key = tabKey(tabId);
      if (!entries.has(key)) entries.set(key, new Map());
      entries.get(key).set(toolCacheKey(toolCall), { result, expiresAt: now() + ttlMs });
    },
    invalidateTab(tabId) {
      entries.delete(tabKey(tabId));
    },
    invalidateAll() {
      entries.clear();
    },
  };
}
