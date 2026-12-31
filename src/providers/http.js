// HTTP comum dos providers: timeout, headers e erros tipados/redigidos.
import { ProviderError, classifyProviderHttpError, redactText } from '../core/provider-errors.js';
import { createRateLimiter, parseRetryAfter, backoffDelay, parseRateLimitHeaders } from '../core/rate-limiter.js';

// Fase 16.2: um limitador de janela deslizante por origem+label (memoria do SW).
// Recria o limitador quando o limite configuravel muda.
const limiters = new Map();
function limiterFor(key, rateLimit) {
  const maxRequests = rateLimit.maxRequests;
  const windowMs = rateLimit.windowMs ?? 60000;
  const current = limiters.get(key);
  if (current && current.maxRequests === maxRequests && current.windowMs === windowMs) return current.limiter;
  const limiter = createRateLimiter({ maxRequests, windowMs });
  limiters.set(key, { limiter, maxRequests, windowMs });
  return limiter;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Fase 16.2: ultima cota vista por label (memoria apenas; sem header, nada de UI).
const rateLimitInfo = new Map();
export function getRateLimitInfo(label) {
  const info = rateLimitInfo.get(label);
  return info ? { ...info } : null;
}
export function clearRateLimitInfo(label) {
  rateLimitInfo.delete(label);
}

export function joinUrl(baseUrl, path) {
  const base = String(baseUrl || '').replace(/\/+$/, '');
  const suffix = String(path || '');
  if (!suffix) return base;
  return `${base}${suffix.startsWith('/') ? suffix : `/${suffix}`}`;
}

export function providerHeaders(config, extra = {}) {
  const headers = {
    Accept: 'application/json',
    ...(config?.headers || {}),
    ...extra,
  };
  const key = String(config?.apiKey || '').trim();
  if (key && !Object.keys(headers).some((h) => h.toLowerCase() === 'authorization' || h.toLowerCase() === 'x-api-key' || h.toLowerCase() === 'x-goog-api-key')) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

export async function providerFetchJson({ url, method = 'GET', headers = {}, body = null, timeoutMs = 30000, label = 'Provider', secrets = [], rateLimit = null, onRateLimit = null }) {
  const ms = Math.min(Math.max(Number(timeoutMs) || 30000, 1000), 120000);
  // Fase 16.2: respeita a janela local antes de chamar (so se habilitado).
  if (rateLimit?.enabled) {
    let origin = url;
    try { origin = new URL(url).origin; } catch { /* usa url */ }
    const limiter = limiterFor(`${label}:${origin}`, rateLimit);
    const gate = limiter.tryAcquire();
    if (!gate.allowed && gate.retryAfterMs > 0) await sleep(gate.retryAfterMs);
  }
  const maxRetries = rateLimit?.enabled ? (rateLimit.maxRetries ?? 3) : (method === 'GET' ? 1 : 0);
  let res;
  for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
    try {
      res = await fetch(url, {
        method,
        headers: { ...(body != null ? { 'Content-Type': 'application/json' } : {}), ...headers },
        body: body != null ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(ms),
      });
    } catch (e) {
      const msg = redactText(String(e?.message || e), secrets);
      if (/abort|timeout/i.test(msg)) {
        throw new ProviderError('PROVIDER_TIMEOUT', `${label} nao respondeu em ${ms}ms`, { body: msg });
      }
      throw new ProviderError('PROVIDER_OFFLINE', `${label} offline ou inacessivel (servidor nao respondeu; para Ollama verifique OLLAMA_ORIGINS=*)`, { body: msg });
    }
    if (res.headers) {
      const parsed = parseRateLimitHeaders(res.headers);
      if (parsed) {
        rateLimitInfo.set(label, { remaining: parsed.remaining, reset: parsed.reset, at: Date.now() });
        if (onRateLimit) { try { onRateLimit(parsed); } catch { /* ignore */ } }
      }
    }
    const retryable = res.status === 429 || res.status === 503 || (method === 'GET' && [500, 502, 504].includes(res.status));
    if (attempt <= maxRetries && retryable) {
      const fromHeader = parseRetryAfter(res.headers?.get?.('retry-after'));
      await sleep(fromHeader ?? backoffDelay(attempt, { baseMs: rateLimit?.retryBaseMs ?? (method === 'GET' ? 250 : 1000), maxMs: rateLimit?.retryMaxMs ?? 8000 }));
      continue;
    }
    break;
  }
  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    const clean = redactText(raw, secrets).slice(0, 600);
    throw classifyProviderHttpError(res.status, clean, label);
  }
  if (res.status === 204) return null;
  const text = await res.text();
  if (!text.trim()) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new ProviderError('PROVIDER_INVALID_RESPONSE', `${label} retornou JSON invalido`, { body: text.slice(0, 200) });
  }
}
