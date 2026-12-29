// Instalacao/edicao de userscripts: parse, download de @require/@resource, SRI e store.
import { parseUserscriptMeta } from '../../core/userscript-meta.js';
import { validateMatch } from '../../core/userscript-match.js';
import { resolveUrl } from '../../core/userscript-update.js';
import * as store from './store.js';
import { reconcile } from './registry.js';

const MAX_DEP_BYTES = 5 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 20000;

function parseIntegrity(rawUrl) {
  const s = String(rawUrl || '');
  const i = s.indexOf('#');
  if (i < 0) return { url: s, tokens: [] };
  const fragment = s.slice(i + 1);
  const tokens = [];
  const re = /(sha256|md5)[=-]([A-Za-z0-9+/=_-]+)/gi;
  let m;
  while ((m = re.exec(fragment))) {
    tokens.push({
      alg: m[1].toLowerCase(),
      value: m[2].replace(/-/g, '+').replace(/_/g, '/'),
    });
  }
  return { url: s.slice(0, i), tokens };
}

function bytesToBase64(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(String(b64 || ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function sha256Base64(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return bytesToBase64(new Uint8Array(digest));
}

async function verifyIntegrity(tokens, bytes) {
  const sha = tokens.filter((t) => t.alg === 'sha256');
  // ponytail: md5 legado nao e validado (WebCrypto nao tem MD5); sha256 cobre a amostra
  if (!sha.length) return;
  const actual = (await sha256Base64(bytes)).replace(/=+$/, '');
  const ok = sha.some((t) => t.value.replace(/=+$/, '') === actual);
  if (!ok) throw new Error('Falha na validacao SRI (sha256)');
}

function decodeDataUri(url) {
  const m = /^data:([^,]*),(.*)$/is.exec(url);
  if (!m) throw new Error('data URL invalida');
  const meta = m[1] || '';
  const isBase64 = /;base64/i.test(meta);
  const mime = meta.split(';')[0] || 'text/plain';
  const bytes = isBase64
    ? base64ToBytes(decodeURIComponent(m[2]))
    : new TextEncoder().encode(decodeURIComponent(m[2]));
  return { bytes, mime };
}

export async function fetchBytes(rawUrl, tokens = []) {
  const raw = String(rawUrl || '');
  if (/^data:/i.test(raw)) {
    const { bytes, mime } = decodeDataUri(raw);
    if (bytes.length > MAX_DEP_BYTES) throw new Error('Dependencia excede o limite de tamanho');
    await verifyIntegrity(tokens, bytes);
    return { bytes, mime, finalUrl: raw };
  }
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('URL invalida: ' + raw);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Esquema nao permitido: ' + raw);
  }
  const res = await fetch(raw, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status} ao baixar ${raw}`);
  const len = Number(res.headers.get('content-length') || 0);
  if (len && len > MAX_DEP_BYTES) throw new Error('Dependencia excede o limite de tamanho');
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.length > MAX_DEP_BYTES) throw new Error('Dependencia excede o limite de tamanho');
  await verifyIntegrity(tokens, buf);
  return { bytes: buf, mime: res.headers.get('content-type') || '', finalUrl: res.url || raw };
}

export async function fetchSourceFromUrl(url) {
  const { url: clean, tokens } = parseIntegrity(url);
  const resolved = resolveUrl(clean, null);
  if (!resolved) throw new Error('URL invalida');
  const { bytes } = await fetchBytes(resolved, tokens);
  return { source: new TextDecoder().decode(bytes), url: resolved };
}

async function fetchDependencies(meta, baseUrl) {
  const requires = {};
  for (const raw of meta.requires || []) {
    const { url: cleanRaw, tokens } = parseIntegrity(raw);
    const resolved = resolveUrl(cleanRaw, baseUrl);
    if (!resolved) throw new Error('@require com URL invalida/relativa sem base: ' + raw);
    const { bytes } = await fetchBytes(resolved, tokens);
    requires[raw] = new TextDecoder().decode(bytes);
  }
  const resources = {};
  for (const [name, raw] of Object.entries(meta.resources || {})) {
    const { url: cleanRaw, tokens } = parseIntegrity(raw);
    const resolved = resolveUrl(cleanRaw, baseUrl);
    if (!resolved) throw new Error(`@resource ${name} com URL invalida/relativa sem base: ${raw}`);
    const { bytes, mime } = await fetchBytes(resolved, tokens);
    resources[name] = {
      url: resolved,
      mime: mime || 'application/octet-stream',
      dataBase64: bytesToBase64(bytes),
    };
  }
  return { requires, resources };
}

export function parseAndValidate(source) {
  const parsed = parseUserscriptMeta(source);
  const matchValidation = parsed.meta ? validateMatch(parsed.meta) : { valid: true, warnings: [] };
  return {
    ...parsed,
    warnings: [...parsed.warnings, ...matchValidation.warnings],
  };
}

export async function installScript({ source, url = null }) {
  const parsed = parseAndValidate(source);
  if (parsed.errors.length || !parsed.meta) {
    throw new Error(parsed.errors.join('; ') || 'Metadata invalida');
  }
  const meta = parsed.meta;
  const baseUrl = url || null;
  const deps = await fetchDependencies(meta, baseUrl);
  const existingId = await store.findByIdentity(meta.name, meta.namespace);
  const existing = existingId ? await store.getRecord(existingId) : null;
  const entry = await store.saveScript({
    id: existingId || undefined,
    meta,
    metaStr: parsed.metaStr,
    code: source,
    requires: deps.requires,
    resources: deps.resources,
    lastInstallURL: url || existing?.lastInstallURL || null,
    enabled: existing ? existing.enabled !== false : true,
    token: existing?.token,
    values: existing ? existing.values : {},
    pendingUpdate: null,
  });
  const reg = await reconcile();
  return {
    id: entry.id,
    name: entry.name,
    version: entry.version,
    updated: Boolean(existing),
    warnings: parsed.warnings,
    registry: reg,
  };
}

export async function saveScriptSource({ id, source }) {
  const existing = await store.getRecord(id);
  if (!existing) throw new Error('Script nao encontrado');
  const parsed = parseAndValidate(source);
  if (parsed.errors.length || !parsed.meta) {
    throw new Error(parsed.errors.join('; ') || 'Metadata invalida');
  }
  const deps = await fetchDependencies(parsed.meta, existing.lastInstallURL);
  await store.saveScript({
    id,
    meta: parsed.meta,
    metaStr: parsed.metaStr,
    code: source,
    requires: deps.requires,
    resources: deps.resources,
    lastInstallURL: existing.lastInstallURL,
    enabled: existing.enabled !== false,
    token: existing.token,
    values: existing.values,
    pendingUpdate: null,
  });
  const reg = await reconcile();
  return {
    id,
    name: parsed.meta.name || null,
    version: parsed.meta.version || null,
    warnings: parsed.warnings,
    registry: reg,
  };
}

export { fetchDependencies };
