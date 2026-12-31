// Rate limiting com backoff (Fase 16.2): janela deslizante por provider,
// parse de Retry-After e backoff exponencial. Modulo puro, relogio injetavel.
// ponytail: limites sao defensivos (evitar 429 de nuvem); nao e controle de
// acesso. Providers locais tem limite desligado por padrao.

function intIn(value, min, max, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : fallback;
}

export function normalizeRateLimit(raw = {}, { local = false } = {}) {
  if (!raw || typeof raw !== 'object') raw = {};
  const maxRequests = intIn(raw.maxRequests, 0, 1000, local ? 0 : 20);
  return {
    enabled: maxRequests > 0,
    maxRequests,
    windowMs: intIn(raw.windowMs, 1000, 3600000, 60000),
    maxRetries: intIn(raw.maxRetries, 0, 5, 3),
    retryBaseMs: intIn(raw.retryBaseMs, 0, 10000, 1000),
    retryMaxMs: intIn(raw.retryMaxMs, 0, 30000, 8000),
  };
}

export function createRateLimiter({ maxRequests = 20, windowMs = 60000, now = Date.now } = {}) {
  const hits = [];
  const prune = (t) => {
    while (hits.length && hits[0] <= t - windowMs) hits.shift();
  };
  return {
    tryAcquire() {
      const t = now();
      prune(t);
      if (hits.length < maxRequests) {
        hits.push(t);
        return { allowed: true, retryAfterMs: 0 };
      }
      return { allowed: false, retryAfterMs: Math.max(0, hits[0] + windowMs - t) };
    },
    remaining() {
      prune(now());
      return Math.max(0, maxRequests - hits.length);
    },
    reset() { hits.length = 0; },
  };
}

export function parseRetryAfter(value, nowMs = Date.now()) {
  if (value == null || value === '') return null;
  const text = String(value).trim();
  if (/^\d+(\.\d+)?$/.test(text)) return Math.min(30000, Math.max(0, Math.round(Number(text) * 1000)));
  const dateMs = Date.parse(text);
  if (Number.isFinite(dateMs)) return Math.min(30000, Math.max(0, dateMs - nowMs));
  return null;
}

export function backoffDelay(attempt, { baseMs = 1000, maxMs = 8000 } = {}) {
  const n = Math.max(1, Math.trunc(Number(attempt) || 1));
  return Math.min(maxMs, baseMs * 2 ** (n - 1));
}

// Headers de cota conhecidos (Anthropic/OpenAI-style); retorna so o que existir.
export function parseRateLimitHeaders(headers) {
  if (!headers || typeof headers.get !== 'function') return null;
  const pick = (...names) => {
    for (const name of names) {
      const v = headers.get(name);
      if (v != null && v !== '') return v;
    }
    return null;
  };
  const remaining = pick('anthropic-ratelimit-requests-remaining', 'x-ratelimit-remaining-requests');
  const reset = pick('anthropic-ratelimit-requests-reset', 'x-ratelimit-reset-requests', 'x-ratelimit-reset');
  if (!remaining && !reset) return null;
  return { remaining, reset };
}

// Label visivel do indicador de cota: trunca reset longo (ex.: data HTTP) para
// manter o header compacto; title guarda o texto completo para tooltip.
export function formatRateLimitInfo(info, { maxResetChars = 16 } = {}) {
  if (!info || info.remaining == null) return null;
  const remaining = String(info.remaining);
  const reset = info.reset != null ? String(info.reset).trim() : '';
  const full = `Cota: ${remaining}${reset ? ` (reset ${reset})` : ''}`;
  const shortReset = reset.length > maxResetChars ? `${reset.slice(0, maxResetChars)}...` : reset;
  const label = `Cota: ${remaining}${shortReset ? ` (reset ${shortReset})` : ''}`;
  return { label, title: full };
}
