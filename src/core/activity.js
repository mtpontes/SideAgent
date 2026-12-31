// Trilha de atividade (Fase 13.3): resumo curto e seguro de resultados de
// tools para exibicao. Modulo puro; nunca inclui payloads brutos da pagina.
export function summarizeToolResult(name, result) {
  if (result == null) return 'sem resultado';
  if (typeof result !== 'object') return String(result).slice(0, 120);
  if (result.success === false || result.error) {
    return `erro: ${String(result.error || 'falhou').slice(0, 120)}`;
  }
  if (result.screenshot) return 'screenshot capturado';
  if (result.cached) return 'ok (cache)';
  if (Array.isArray(result.tabs)) return `ok (${result.tabs.length} abas)`;
  if (Array.isArray(result)) return `ok (${result.length} itens)`;
  return 'ok';
}

export function summarizeArgs(args, max = 80) {
  if (args == null || typeof args !== 'object' || Array.isArray(args)) return '';
  const parts = [];
  for (const [key, value] of Object.entries(args)) {
    if (value == null || value === '') continue;
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    if (text) parts.push(`${key}: ${text}`);
  }
  const joined = parts.join(', ');
  return joined.length > max ? `${joined.slice(0, max)}...` : joined;
}

export function formatActivityEntry({ name, summary, durationMs, args, status } = {}) {
  let base = `${name || 'tool'}: ${summary || 'ok'}`;
  if (status && status !== 'ok') base += ` [${status}]`;
  const argText = summarizeArgs(args);
  if (argText) base += ` (${argText})`;
  return Number.isFinite(durationMs) ? `${base} (${Math.max(0, Math.round(durationMs))}ms)` : base;
}

export function formatIteration(n) {
  return `Iteracao ${n}`;
}

export function formatContextRetry({ scale } = {}) {
  return `Contexto excedido; reduzindo orcamento (${Math.round((Number(scale) || 1) * 100)}%)`;
}

export function formatProviderError(e) {
  return `Erro do provider: ${String(e?.message || e || 'desconhecido').slice(0, 120)}`;
}

export function truncateThinking(text, max = 500) {
  const t = String(text || '').trim().replace(/\s+/g, ' ');
  return t.length > max ? `${t.slice(0, max)}...` : t;
}
