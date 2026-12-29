// HTTP comum dos providers: timeout, headers e erros tipados/redigidos.
import { ProviderError, classifyProviderHttpError, redactText } from '../core/provider-errors.js';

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

export async function providerFetchJson({ url, method = 'GET', headers = {}, body = null, timeoutMs = 30000, label = 'Provider', secrets = [] }) {
  const ms = Math.min(Math.max(Number(timeoutMs) || 30000, 1000), 120000);
  let res;
  const attempts = method === 'GET' ? 2 : 1;
  for (let attempt = 1; attempt <= attempts; attempt++) {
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
    if (method === 'GET' && attempt < attempts && [429, 500, 502, 503, 504].includes(res.status)) {
      await new Promise((r) => setTimeout(r, 250));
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
