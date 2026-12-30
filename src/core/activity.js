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

export function formatActivityEntry({ name, summary, durationMs } = {}) {
  const base = `${name || 'tool'}: ${summary || 'ok'}`;
  return Number.isFinite(durationMs) ? `${base} (${Math.max(0, Math.round(durationMs))}ms)` : base;
}

export function truncateThinking(text, max = 500) {
  const t = String(text || '').trim().replace(/\s+/g, ' ');
  return t.length > max ? `${t.slice(0, max)}...` : t;
}
