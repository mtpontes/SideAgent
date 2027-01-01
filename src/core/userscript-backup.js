// Backup Tampermonkey: leitor/escritor ZIP e parser/serializer puros (sem chrome/DOM).
import { encodeGmValue } from './gm-shim.js';

export const BACKUP_LIMITS = {
  MAX_BACKUP_BYTES: 10 * 1024 * 1024,
  MAX_UNZIPPED_BYTES: 40 * 1024 * 1024,
  MAX_ZIP_ENTRIES: 2000,
  MAX_BACKUP_SCRIPTS: 500,
  MAX_VALUES_PER_SCRIPT: 500,
  MAX_VALUE_CHARS: 256 * 1024,
  MAX_SOURCE_CHARS: 4 * 1024 * 1024,
};

export function looksLikeZip(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 4) return false;
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return false; // PK
  return (bytes[2] === 0x03 && bytes[3] === 0x04)
    || (bytes[2] === 0x05 && bytes[3] === 0x06)
    || (bytes[2] === 0x07 && bytes[3] === 0x08);
}

export function bytesToBase64(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function base64ToBytes(base64) {
  let text = String(base64 ?? '').trim();
  if (!text) return new Uint8Array(0);
  if (text.startsWith('data:')) {
    const comma = text.indexOf(',');
    if (comma < 0) throw new Error('Base64 invalido: data URL sem conteudo');
    text = text.slice(comma + 1);
  }
  text = text.replace(/\s+/g, '');
  if (!text) return new Uint8Array(0);
  if (/[^A-Za-z0-9+/=]/.test(text)) throw new Error('Base64 invalido: caracteres nao permitidos');
  let bin;
  try {
    bin = atob(text);
  } catch {
    throw new Error('Base64 invalido');
  }
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function sanitizeBackupFilename(name, fallback = 'script') {
  const cleaned = String(name ?? '')
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 100)
    .trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') return fallback;
  return cleaned;
}

function isEncodedGmValue(value) {
  if (typeof value !== 'string' || value.length < 1) return false;
  const type = value[0];
  const rest = value.slice(1);
  if (type === 's') return true;
  if (type === 'n') return rest !== '' && Number.isFinite(Number(rest));
  if (type === 'b') return rest === 'true' || rest === 'false';
  if (type === 'o') {
    if (rest === '') return false;
    try { JSON.parse(rest); return true; } catch { return false; }
  }
  return false;
}

function unwrapStorageValue(value) {
  if (value && typeof value === 'object' && !Array.isArray(value) && 'value' in value) {
    return value.value;
  }
  return value;
}

export function normalizeTampermonkeyStorage(raw) {
  if (raw == null) return {};
  let parsed = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return {};
    try { parsed = JSON.parse(trimmed); } catch { return {}; }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  let data = parsed;
  if (parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data)) {
    // { data: {...} } wrapper; only unwrap when it looks like a storage map
    // (keep the outer object if data is not a plain map of values)
    data = parsed.data;
  }
  const entries = Object.entries(data);
  if (entries.length > BACKUP_LIMITS.MAX_VALUES_PER_SCRIPT) {
    throw new Error('Storage excede o limite de valores por script');
  }
  const unwrapped = entries.map(([key, value]) => [key, unwrapStorageValue(value)]);
  if (unwrapped.length && unwrapped.every(([, value]) => isEncodedGmValue(value))) {
    const out = {};
    for (const [key, value] of unwrapped) {
      if (value.length > BACKUP_LIMITS.MAX_VALUE_CHARS) throw new Error('Valor GM excede o limite de tamanho');
      out[key] = value;
    }
    return out;
  }
  const out = {};
  for (const [key, value] of unwrapped) {
    if (value === null || value === undefined) continue;
    const encoded = encodeGmValue(value);
    if (encoded == null) continue;
    if (encoded.length > BACKUP_LIMITS.MAX_VALUE_CHARS) throw new Error('Valor GM excede o limite de tamanho');
    out[key] = encoded;
  }
  return out;
}

// CRC32
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function u16(bytes, offset) { return bytes[offset] | (bytes[offset + 1] << 8); }
function u32(bytes, offset) {
  return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
}

async function inflateRaw(bytes, maxBytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream indisponivel para descomprimir ZIP deflate');
  }
  if (maxBytes <= 0) {
    throw new Error('ZIP excede o limite total de tamanho descomprimido');
  }
  let stream;
  try {
    const input = new ReadableStream({
      start(controller) { controller.enqueue(bytes); controller.close(); },
    });
    stream = input.pipeThrough(new DecompressionStream('deflate-raw'));
  } catch (e) {
    throw new Error('Falha ao descomprimir entrada ZIP: ' + String(e?.message || e));
  }
  const chunks = [];
  let total = 0;
  try {
    for await (const chunk of stream) {
      const part = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
      total += part.byteLength;
      if (total > maxBytes) {
        throw new Error('ZIP excede o limite total de tamanho descomprimido');
      }
      chunks.push(part);
    }
  } catch (e) {
    if (e instanceof Error && e.message.includes('limite')) throw e;
    throw new Error('Falha ao descomprimir entrada ZIP: ' + String(e?.message || e));
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength; }
  return out;
}

async function readZipEntries(bytes) {
  // Localizar EOCD
  let eocd = -1;
  const minPos = Math.max(0, bytes.length - 65557 - 22);
  for (let i = bytes.length - 22; i >= minPos; i -= 1) {
    if (u32(bytes, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ZIP invalido: EOCD nao encontrado');
  const totalEntries = u16(bytes, eocd + 10);
  const cdSize = u32(bytes, eocd + 12);
  const cdOffset = u32(bytes, eocd + 16);
  if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new Error('ZIP invalido: zip64 nao suportado');
  }
  if (totalEntries > BACKUP_LIMITS.MAX_ZIP_ENTRIES) throw new Error('ZIP excede o limite de entradas');
  if (cdOffset + cdSize > bytes.length) throw new Error('ZIP invalido: diretorio central fora dos limites');
  const entries = [];
  let pos = cdOffset;
  let totalUnzipped = 0;
  for (let index = 0; index < totalEntries; index += 1) {
    if (pos + 46 > bytes.length) throw new Error('ZIP invalido: central directory truncado');
    if (u32(bytes, pos) !== 0x02014b50) throw new Error('ZIP invalido: assinatura de central directory invalida');
    const method = u16(bytes, pos + 10);
    const expectedCrc = u32(bytes, pos + 16);
    const compSize = u32(bytes, pos + 20);
    const uncompSize = u32(bytes, pos + 24);
    const nameLen = u16(bytes, pos + 28);
    const extraLen = u16(bytes, pos + 30);
    const commentLen = u16(bytes, pos + 32);
    const localOffset = u32(bytes, pos + 42);
    if (compSize === 0xffffffff || uncompSize === 0xffffffff || localOffset === 0xffffffff) {
      throw new Error('ZIP invalido: zip64 nao suportado');
    }
    if (pos + 46 + nameLen + extraLen + commentLen > bytes.length) throw new Error('ZIP invalido: entrada truncada');
    const nameBytes = bytes.subarray(pos + 46, pos + 46 + nameLen);
    const name = new TextDecoder('utf-8').decode(nameBytes);
    pos += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    if (uncompSize > BACKUP_LIMITS.MAX_UNZIPPED_BYTES) throw new Error('Entrada ZIP excede o limite de tamanho descomprimido');
    if (totalUnzipped + uncompSize > BACKUP_LIMITS.MAX_UNZIPPED_BYTES) throw new Error('ZIP excede o limite total de tamanho descomprimido');
    if (method !== 0 && method !== 8) throw new Error(`Metodo de compressao ZIP nao suportado: ${method}`);
    if (localOffset + 30 > bytes.length) throw new Error('ZIP invalido: local header fora dos limites');
    if (u32(bytes, localOffset) !== 0x04034b50) throw new Error('ZIP invalido: assinatura de local header invalida');
    const localNameLen = u16(bytes, localOffset + 26);
    const localExtraLen = u16(bytes, localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    if (dataStart + compSize > bytes.length) throw new Error('ZIP invalido: dados de entrada fora dos limites');
    const comp = bytes.subarray(dataStart, dataStart + compSize);
    const remaining = BACKUP_LIMITS.MAX_UNZIPPED_BYTES - totalUnzipped;
    let data;
    if (method === 0) {
      data = comp.slice(0, Math.min(comp.length, uncompSize));
    } else {
      data = await inflateRaw(comp, remaining);
    }
    totalUnzipped += data.length;
    if (totalUnzipped > BACKUP_LIMITS.MAX_UNZIPPED_BYTES) throw new Error('ZIP excede o limite total de tamanho descomprimido');
    if (crc32(data) !== expectedCrc) throw new Error('ZIP invalido: CRC nao confere');
    entries.push({ name, data });
  }
  return entries;
}

function isIgnoredZipName(name) {
  const base = name.split('/').pop() || '';
  const lower = base.toLowerCase();
  if (lower.includes('.user.js-')) return true;
  if (lower.endsWith('.user.sub.js') || lower.endsWith('.sub.options.json')) return true;
  if (lower.includes('violentmonkey')) return true;
  return false;
}

function parseOptionsObject(obj) {
  if (!obj || typeof obj !== 'object') return { enabled: true, position: null, downloadUrl: null, uuid: null };
  let enabled = true;
  if (obj.settings && typeof obj.settings.enabled === 'boolean') enabled = obj.settings.enabled;
  else if (obj.options?.settings && typeof obj.options.settings.enabled === 'boolean') enabled = obj.options.settings.enabled;
  else if (typeof obj.enabled === 'boolean') enabled = obj.enabled;
  else if (obj.options && typeof obj.options.enabled === 'boolean') enabled = obj.options.enabled;
  let position = null;
  const rawPos = obj.settings?.position ?? obj.options?.settings?.position ?? obj.position ?? obj.options?.position ?? null;
  if (typeof rawPos === 'number' && Number.isFinite(rawPos)) position = rawPos;
  const downloadUrl = obj.meta?.file_url || obj.options?.meta?.file_url || obj.file_url || obj.options?.file_url
    || obj.downloadURL || obj.downloadUrl || null;
  const uuid = obj.meta?.uuid ?? obj.options?.meta?.uuid ?? obj.uuid ?? obj.options?.uuid ?? null;
  return { enabled, position, downloadUrl: downloadUrl || null, uuid: uuid ?? null };
}

function decodeSourceFromBase64(text) {
  try {
    const bytes = base64ToBytes(text);
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return null;
  }
}

function extractSource(raw) {
  if (typeof raw !== 'string') return null;
  if (raw.includes('==UserScript==')) return raw;
  const decoded = decodeSourceFromBase64(raw);
  if (decoded && decoded.includes('==UserScript==')) return decoded;
  return null;
}

function pickJsonField(entry, fields) {
  for (const field of fields) {
    if (entry[field] !== undefined) return entry[field];
  }
  return undefined;
}

function buildScriptFromJsonEntry(entry, fallbackName) {
  // Retorna { script } ou { skipped }
  const name = entry.filename || entry.fileName || entry.name || fallbackName;
  const rawSource = pickJsonField(entry, ['source', 'script', 'code', 'value']);
  const source = extractSource(rawSource);
  if (!source) return { skipped: { name: String(name || fallbackName), reason: 'fonte ausente ou invalida' } };
  if (source.length > BACKUP_LIMITS.MAX_SOURCE_CHARS) {
    return { skipped: { name: String(name || fallbackName), reason: 'fonte excede o limite de tamanho' } };
  }
  let enabled = true;
  if (typeof entry.enabled === 'boolean') enabled = entry.enabled;
  else if (typeof entry.options?.enabled === 'boolean') enabled = entry.options.enabled;
  else if (typeof entry.options?.settings?.enabled === 'boolean') enabled = entry.options.settings.enabled;
  else if (typeof entry.settings?.enabled === 'boolean') enabled = entry.settings.enabled;
  let position = null;
  const rawPos = entry.position ?? entry.options?.position ?? entry.options?.settings?.position ?? entry.settings?.position ?? null;
  if (typeof rawPos === 'number' && Number.isFinite(rawPos)) position = rawPos;
  const storageRaw = pickJsonField(entry, ['storage', 'values', 'data']);
  const optStorageRaw = entry.options ? pickJsonField(entry.options, ['storage', 'values']) : undefined;
  const rawStorage = storageRaw !== undefined ? storageRaw : optStorageRaw;
  const hasStorage = storageRaw !== undefined || optStorageRaw !== undefined;
  const hasOptions = Boolean(entry.options && typeof entry.options === 'object') || Boolean(entry.settings && typeof entry.settings === 'object');
  let values = {};
  try {
    values = rawStorage !== undefined ? normalizeTampermonkeyStorage(rawStorage) : {};
  } catch (e) {
    return { skipped: { name: String(name || fallbackName), reason: String(e?.message || e) } };
  }
  const downloadUrl = entry.file_url || entry.downloadURL || entry.downloadUrl
    || entry.options?.meta?.file_url || entry.meta?.file_url || entry.options?.file_url || null;
  const uuid = entry.uuid ?? entry.meta?.uuid ?? entry.options?.meta?.uuid ?? entry.options?.uuid ?? null;
  return {
    script: {
      source,
      filename: String(name || fallbackName),
      enabled,
      position,
      values,
      hasStorage,
      hasOptions,
      downloadUrl: downloadUrl || null,
      uuid: uuid ?? null,
    },
  };
}

function collectJsonEntries(root) {
  if (Array.isArray(root)) return root;
  if (root && typeof root === 'object') {
    if (Array.isArray(root.scripts)) return root.scripts;
    if (root.data && Array.isArray(root.data.scripts)) return root.data.scripts;
    if (pickJsonField(root, ['source', 'script', 'code', 'value']) !== undefined) return [root];
  }
  return null;
}

function parseJsonRoot(root, scripts, skipped) {
  const entries = collectJsonEntries(root);
  if (!entries) return;
  entries.forEach((entry, index) => {
    const fallback = `script ${index + 1}`;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      skipped.push({ name: fallback, reason: 'entrada invalida' });
      return;
    }
    const { script, skipped: skip } = buildScriptFromJsonEntry(entry, fallback);
    if (skip) { skipped.push(skip); return; }
    if (scripts.length >= BACKUP_LIMITS.MAX_BACKUP_SCRIPTS) {
      skipped.push({ name: script.filename, reason: 'limite de scripts do backup excedido' });
      return;
    }
    scripts.push(script);
  });
}

function parseJsonText(text) {
  let root;
  try { root = JSON.parse(text); } catch { throw new Error('Backup invalido: JSON malformado'); }
  const scripts = [];
  const skipped = [];
  parseJsonRoot(root, scripts, skipped);
  if (!scripts.length && !skipped.length) throw new Error('Nenhum userscript encontrado no backup');
  return { format: 'json', scripts, skipped };
}

async function parseZipBackup(bytes) {
  const entries = await readZipEntries(bytes);
  const scripts = [];
  const skipped = [];
  const groups = new Map(); // key -> { stem, dir, source, optionsRaw, storageRaw, order }
  const legacy = [];
  for (const entry of entries) {
    if (isIgnoredZipName(entry.name)) continue;
    const parts = entry.name.split('/');
    const base = parts.pop() || '';
    const dir = parts.join('/');
    if (base.endsWith('.user.js')) {
      const stem = base.slice(0, -'.user.js'.length);
      const key = `${dir}\0${stem}`;
      if (!groups.has(key)) groups.set(key, { stem, dir, source: null, optionsRaw: null, storageRaw: null });
      groups.get(key).source = new TextDecoder('utf-8').decode(entry.data);
    } else if (base.endsWith('.options.json')) {
      const stem = base.slice(0, -'.options.json'.length);
      const key = `${dir}\0${stem}`;
      if (!groups.has(key)) groups.set(key, { stem, dir, source: null, optionsRaw: null, storageRaw: null });
      try { groups.get(key).optionsRaw = JSON.parse(new TextDecoder('utf-8').decode(entry.data)); } catch { groups.get(key).optionsRaw = {}; }
    } else if (base.endsWith('.storage.json')) {
      const stem = base.slice(0, -'.storage.json'.length);
      const key = `${dir}\0${stem}`;
      if (!groups.has(key)) groups.set(key, { stem, dir, source: null, optionsRaw: null, storageRaw: null });
      try { groups.get(key).storageRaw = JSON.parse(new TextDecoder('utf-8').decode(entry.data)); } catch { groups.get(key).storageRaw = {}; }
    } else if (base.endsWith('.txt') || base.endsWith('.json')) {
      legacy.push({ base, data: entry.data });
    }
    // demais arquivos ignorados
  }
  for (const group of groups.values()) {
    if (!group.source) continue; // orfaos sem script: ignorados
    if (!group.source.includes('==UserScript==')) {
      skipped.push({ name: group.stem, reason: 'bloco ==UserScript== ausente' });
      continue;
    }
    if (group.source.length > BACKUP_LIMITS.MAX_SOURCE_CHARS) {
      skipped.push({ name: group.stem, reason: 'fonte excede o limite de tamanho' });
      continue;
    }
    const opts = group.optionsRaw ? parseOptionsObject(group.optionsRaw) : { enabled: true, position: null, downloadUrl: null, uuid: null };
    let values = {};
    try {
      values = group.storageRaw != null ? normalizeTampermonkeyStorage(group.storageRaw) : {};
    } catch (e) {
      skipped.push({ name: group.stem, reason: String(e?.message || e) });
      continue;
    }
    if (scripts.length >= BACKUP_LIMITS.MAX_BACKUP_SCRIPTS) {
      skipped.push({ name: group.stem, reason: 'limite de scripts do backup excedido' });
      continue;
    }
    scripts.push({
      source: group.source,
      filename: group.stem,
      enabled: opts.enabled !== false,
      position: opts.position ?? null,
      values,
      hasStorage: group.storageRaw != null,
      hasOptions: group.optionsRaw != null,
      downloadUrl: opts.downloadUrl ?? null,
      uuid: opts.uuid ?? null,
    });
  }
  for (const { base, data } of legacy) {
    const text = new TextDecoder('utf-8').decode(data);
    const stem = base.replace(/\.(txt|json)$/i, '');
    let parsed = null;
    try { parsed = JSON.parse(text); } catch { parsed = null; }
    if (parsed != null) {
      if (Array.isArray(parsed) || (parsed && Array.isArray(parsed.scripts)) || (parsed && parsed.data && Array.isArray(parsed.data.scripts))) {
        parseJsonRoot(parsed, scripts, skipped);
      } else if (parsed && typeof parsed === 'object' && pickJsonField(parsed, ['source', 'script', 'code', 'value']) !== undefined) {
        const { script, skipped: skip } = buildScriptFromJsonEntry(parsed, stem);
        if (skip) skipped.push(skip);
        else if (scripts.length >= BACKUP_LIMITS.MAX_BACKUP_SCRIPTS) skipped.push({ name: script.filename, reason: 'limite de scripts do backup excedido' });
        else scripts.push(script);
      }
      // objetos JSON sem fonte: ignorados
    } else if (text.includes('==UserScript==')) {
      if (text.length > BACKUP_LIMITS.MAX_SOURCE_CHARS) {
        skipped.push({ name: stem, reason: 'fonte excede o limite de tamanho' });
        continue;
      }
      if (scripts.length >= BACKUP_LIMITS.MAX_BACKUP_SCRIPTS) {
        skipped.push({ name: stem, reason: 'limite de scripts do backup excedido' });
        continue;
      }
      scripts.push({
        source: text, filename: stem, enabled: true, position: null, values: {},
        hasStorage: false, hasOptions: false, downloadUrl: null, uuid: null,
      });
    }
  }
  if (!scripts.length && !skipped.length) throw new Error('Nenhum userscript encontrado no backup');
  return { format: 'zip', scripts, skipped };
}

export async function parseTampermonkeyBackup(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new Error('Backup invalido: bytes esperados');
  if (bytes.length === 0) throw new Error('Nenhum userscript encontrado no backup');
  if (looksLikeZip(bytes)) return parseZipBackup(bytes);
  const text = new TextDecoder('utf-8').decode(bytes);
  return parseJsonText(text);
}

// ZIP writer (stored)
function buildZip(entries) {
  // entries: [{ name, data: Uint8Array }]
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const crc = crc32(entry.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true);
    local.setUint16(10, 0, true); // time
    local.setUint16(12, 0x0021, true); // date 1980-01-01
    local.setUint32(14, crc, true);
    local.setUint32(18, entry.data.length, true);
    local.setUint32(22, entry.data.length, true);
    local.setUint16(26, nameBytes.length, true);
    local.setUint16(28, 0, true);
    localParts.push(new Uint8Array(local.buffer), nameBytes, entry.data);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    central.setUint16(6, 20, true);
    central.setUint16(8, 0x0800, true);
    central.setUint16(10, 0, true);
    central.setUint16(12, 0, true);
    central.setUint16(14, 0x0021, true);
    central.setUint32(16, crc, true);
    central.setUint32(20, entry.data.length, true);
    central.setUint32(24, entry.data.length, true);
    central.setUint16(28, nameBytes.length, true);
    central.setUint16(30, 0, true);
    central.setUint16(32, 0, true);
    central.setUint16(34, 0, true);
    central.setUint16(36, 0, true);
    central.setUint32(38, 0, true);
    central.setUint32(42, offset, true);
    centralParts.push(new Uint8Array(central.buffer), nameBytes);
    offset += 30 + nameBytes.length + entry.data.length;
  }
  const cdOffset = offset;
  const cdSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true);
  eocd.setUint16(4, 0, true);
  eocd.setUint16(6, 0, true);
  eocd.setUint16(8, entries.length, true);
  eocd.setUint16(10, entries.length, true);
  eocd.setUint32(12, cdSize, true);
  eocd.setUint32(16, cdOffset, true);
  eocd.setUint16(20, 0, true);
  const total = offset + cdSize + 22;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of [...localParts, ...centralParts, new Uint8Array(eocd.buffer)]) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

export function serializeTampermonkeyBackup(records) {
  const encoder = new TextEncoder();
  const used = new Set();
  const entries = [];
  const list = Array.isArray(records) ? records : [];
  list.forEach((record, index) => {
    const meta = record?.meta || {};
    let stem = sanitizeBackupFilename(meta.name || 'script');
    const key = stem.toLowerCase();
    if (used.has(key)) {
      let n = 2;
      while (used.has(`${stem} (${n})`.toLowerCase())) n += 1;
      stem = `${stem} (${n})`;
    }
    used.add(stem.toLowerCase());
    entries.push({ name: `${stem}.user.js`, data: encoder.encode(String(record?.source || '')) });
    const optionsObj = {
      meta: {
        name: meta.name || stem,
        uuid: record?.id || '',
        modified: record?.updatedAt || record?.installedAt || Date.now(),
        file_url: record?.lastInstallURL || '',
      },
      options: {
        check_for_updates: true,
        comment: null,
        compat_foreach: false,
        compat_metadata: false,
        compat_prototypes: false,
        compat_wrappedjsobject: false,
        compatopts_for_requires: true,
        noframes: meta.noframes ?? null,
        override: {
          merge_connects: true,
          merge_excludes: true,
          merge_includes: true,
          merge_matches: true,
          orig_connects: meta.connects || [],
          orig_excludes: meta.excludes || [],
          orig_includes: meta.includes || [],
          orig_matches: meta.matches || [],
          orig_noframes: meta.noframes ?? null,
          orig_run_at: meta.runAt || 'document-idle',
          use_blockers: [],
          use_connects: meta.connects || [],
          use_excludes: meta.excludes || [],
          use_includes: meta.includes || [],
          use_matches: meta.matches || [],
        },
        run_at: meta.runAt || 'document-idle',
      },
      settings: {
        enabled: record?.enabled !== false,
        position: record?.position ?? index,
      },
    };
    entries.push({ name: `${stem}.options.json`, data: encoder.encode(JSON.stringify(optionsObj, null, 2)) });
    const values = record?.values || {};
    if (values && typeof values === 'object' && Object.keys(values).length) {
      entries.push({
        name: `${stem}.storage.json`,
        data: encoder.encode(JSON.stringify({ data: { ...values }, ts: record?.updatedAt || Date.now() }, null, 2)),
      });
    }
  });
  return buildZip(entries);
}
