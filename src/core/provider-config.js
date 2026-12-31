// Configuracao pura de providers: validacao de baseURL, headers e segredos.
import { LIMITS } from '../shared/constants.js';
import { normalizeRateLimit } from './rate-limiter.js';

export function isLocalHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return false;
  if (host === 'localhost' || host === '::1' || host.endsWith('.local')) return true;
  if (host.startsWith('127.')) return true;
  if (/^10\./.test(host)) return true;
  if (/^192\.168\./.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return true;
  return false;
}

export function validateProviderBaseUrl(raw, { allowEmpty = false } = {}) {
  const text = String(raw || '').trim();
  if (!text) {
    if (allowEmpty) return { ok: true, url: '', local: false };
    return { ok: false, error: 'URL base obrigatoria' };
  }
  let url;
  try { url = new URL(text); } catch { return { ok: false, error: 'URL base invalida' }; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, error: 'URL base deve usar http(s)' };
  if (url.username || url.password) return { ok: false, error: 'URL base nao pode conter credenciais' };
  const local = isLocalHost(url.hostname);
  if (url.protocol === 'http:' && !local) {
    return { ok: false, error: 'HTTP permitido apenas para localhost/LAN privada; use HTTPS para hosts remotos' };
  }
  url.hash = '';
  let out = url.toString();
  if (out.endsWith('/')) out = out.slice(0, -1);
  return { ok: true, url: out, local, https: url.protocol === 'https:' };
}

export function normalizeProviderHeaders(headers) {
  const out = {};
  if (!headers || typeof headers !== 'object') return out;
  let count = 0;
  for (const [rawKey, rawValue] of Object.entries(headers)) {
    if (count >= 30) break;
    const key = String(rawKey || '').trim();
    if (!key) continue;
    out[key] = String(rawValue ?? '');
    count++;
  }
  return out;
}

export function normalizeTimeout(value, fallback = 30000) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(Math.max(Math.round(n), 1000), 120000);
}

export function normalizeProviderConfig(def, raw = {}, sessionKey = '') {
  const defaults = def?.defaults || {};
  const baseUrlInput = raw.baseUrl !== undefined ? raw.baseUrl : (defaults.baseUrl || '');
  const checked = validateProviderBaseUrl(baseUrlInput);
  const baseUrl = checked.ok ? checked.url : (defaults.baseUrl || '');
  const local = checked.ok ? checked.local : Boolean(def?.local);
  return {
    baseUrl,
    baseUrlError: checked.ok ? null : checked.error,
    local,
    https: Boolean(checked.ok && checked.https),
    apiKey: String(raw.apiKey || sessionKey || defaults.apiKey || ''),
    hasLocalKey: Boolean(raw.apiKey),
    hasSessionKey: Boolean(sessionKey),
    headers: normalizeProviderHeaders({ ...(defaults.headers || {}), ...(raw.headers || {}) }),
    defaultModel: String(raw.defaultModel || defaults.defaultModel || ''),
    preset: String(raw.preset || defaults.preset || ''),
    timeoutMs: normalizeTimeout(raw.timeoutMs, defaults.timeoutMs || 30000),
    rateLimit: normalizeRateLimit(raw.rateLimit, { local: checked.ok ? checked.local : Boolean(def?.local) }),
  };
}

export function maskSecret(secret) {
  const s = String(secret || '');
  if (!s) return '';
  if (s.length <= 6) return '***';
  return `${s.slice(0, 3)}...${s.slice(-2)}`;
}

export function providerConfigKey(id) {
  return `providers:config:${id}`;
}

export function providerSessionKey(id) {
  return `providers:session:${id}`;
}

export function maxProviderKeys() {
  return LIMITS.MAX_PROVIDERS || 10;
}
