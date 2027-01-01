import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import {
  BACKUP_LIMITS,
  looksLikeZip,
  bytesToBase64,
  base64ToBytes,
  sanitizeBackupFilename,
  normalizeTampermonkeyStorage,
  parseTampermonkeyBackup,
  serializeTampermonkeyBackup,
} from '../src/core/userscript-backup.js';

const SCRIPT_A = `// ==UserScript==
// @name         Alpha
// @namespace    https://example.com
// @version      1.2.3
// @match        *://*.example.com/*
// @grant        GM_getValue
// ==/UserScript==
console.log('alpha');`;

const SCRIPT_B = `// ==UserScript==
// @name         Beta
// @namespace    https://example.com
// @version      2.0.0
// @match        *://*.other.com/*
// ==/UserScript==
console.log('beta');`;

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i];
    for (let k = 0; k < 8; k += 1) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeZip(entries) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const method = entry.method || 0;
    const raw = entry.data;
    const comp = method === 8 ? new Uint8Array(deflateRawSync(raw)) : raw;
    const crc = crc32(raw);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(8, method, true);
    local.setUint16(12, 0x0021, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, comp.length, true);
    local.setUint32(22, raw.length, true);
    local.setUint16(26, nameBytes.length, true);
    localParts.push(new Uint8Array(local.buffer), nameBytes, comp);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    central.setUint16(6, 20, true);
    central.setUint16(8, 0x0800, true);
    central.setUint16(10, method, true);
    central.setUint16(14, 0x0021, true);
    central.setUint32(16, crc, true);
    central.setUint32(20, comp.length, true);
    central.setUint32(24, raw.length, true);
    central.setUint16(28, nameBytes.length, true);
    central.setUint32(42, offset, true);
    centralParts.push(new Uint8Array(central.buffer), nameBytes);
    offset += 30 + nameBytes.length + comp.length;
  }
  const cdOffset = offset;
  const cdSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true);
  eocd.setUint16(8, entries.length, true);
  eocd.setUint16(10, entries.length, true);
  eocd.setUint32(12, cdSize, true);
  eocd.setUint32(16, cdOffset, true);
  const out = new Uint8Array(offset + cdSize + 22);
  let pos = 0;
  for (const part of [...localParts, ...centralParts, new Uint8Array(eocd.buffer)]) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

function record(overrides = {}) {
  return {
    id: 'id-1',
    meta: { name: 'Alpha', namespace: 'https://example.com', version: '1.2.3', matches: ['*://*.example.com/*'], includes: [], excludes: [], connects: [], runAt: 'document-idle' },
    source: SCRIPT_A,
    enabled: true,
    position: 0,
    values: { greeting: 'shello', count: 'n42' },
    lastInstallURL: 'https://example.com/alpha.user.js',
    installedAt: 1000,
    updatedAt: 2000,
    ...overrides,
  };
}

test('looksLikeZip, base64 round-trip e sanitizeBackupFilename', () => {
  assert.equal(looksLikeZip(new Uint8Array([0x50, 0x4b, 0x03, 0x04])), true);
  assert.equal(looksLikeZip(new Uint8Array([0x50, 0x4b, 0x05, 0x06])), true);
  assert.equal(looksLikeZip(new TextEncoder().encode('hello')), false);
  assert.equal(looksLikeZip(new Uint8Array(2)), false);

  const bytes = new TextEncoder().encode('backup \u00e9');
  assert.deepEqual(base64ToBytes(bytesToBase64(bytes)), bytes);
  assert.deepEqual(base64ToBytes('data:text/plain;base64, ' + bytesToBase64(bytes)), bytes);
  assert.throws(() => base64ToBytes('!!!'), /Base64 invalido/);

  assert.equal(sanitizeBackupFilename('a/b\\c:d*e?f"g<h>i|j'), 'abcdefghij');
  assert.equal(sanitizeBackupFilename('   ', 'fallback'), 'fallback');
  assert.equal(sanitizeBackupFilename('x'.repeat(120)).length, 100);
});

test('normalizeTampermonkeyStorage preserva codificado e codifica valores crus', () => {
  assert.deepEqual(normalizeTampermonkeyStorage({ a: 'shello', n: 'n42', b: 'btrue', o: 'o{"x":1}' }), {
    a: 'shello', n: 'n42', b: 'btrue', o: 'o{"x":1}',
  });
  assert.deepEqual(normalizeTampermonkeyStorage({ a: 'hello', n: 42, b: true, o: { x: 1 } }), {
    a: 'shello', n: 'n42', b: 'btrue', o: 'o{"x":1}',
  });
  assert.deepEqual(normalizeTampermonkeyStorage({ data: { k: { origin: 'x', value: 'v' }, j: { value: 3 } } }), {
    k: 'sv', j: 'n3',
  });
  assert.deepEqual(normalizeTampermonkeyStorage(JSON.stringify({ data: { k: 'sok' } })), { k: 'sok' });
  assert.deepEqual(normalizeTampermonkeyStorage(null), {});
  assert.deepEqual(normalizeTampermonkeyStorage(''), {});
  const many = {};
  for (let i = 0; i <= BACKUP_LIMITS.MAX_VALUES_PER_SCRIPT; i += 1) many[`k${i}`] = 's' + i;
  assert.throws(() => normalizeTampermonkeyStorage(many), /limite de valores/);
});

test('round-trip ZIP: serialize -> parse preserva source, enabled, position e values', async () => {
  const zip = serializeTampermonkeyBackup([
    record(),
    record({
      id: 'id-2',
      meta: { name: 'Beta', namespace: 'https://example.com', version: '2.0.0', matches: ['*://*.other.com/*'], includes: [], excludes: [], connects: [], runAt: 'document-idle' },
      source: SCRIPT_B,
      enabled: false,
      position: 1,
      values: {},
      lastInstallURL: null,
    }),
  ]);
  assert.equal(looksLikeZip(zip), true);
  const parsed = await parseTampermonkeyBackup(zip);
  assert.equal(parsed.format, 'zip');
  assert.equal(parsed.scripts.length, 2);
  assert.equal(parsed.scripts[0].source, SCRIPT_A);
  assert.equal(parsed.scripts[0].enabled, true);
  assert.equal(parsed.scripts[0].position, 0);
  assert.deepEqual(parsed.scripts[0].values, { greeting: 'shello', count: 'n42' });
  assert.equal(parsed.scripts[0].hasStorage, true);
  assert.equal(parsed.scripts[0].hasOptions, true);
  assert.equal(parsed.scripts[0].downloadUrl, 'https://example.com/alpha.user.js');
  assert.equal(parsed.scripts[1].enabled, false);
  assert.equal(parsed.scripts[1].hasStorage, false);
  assert.deepEqual(parsed.skipped, []);
});

test('serialize gera sufixo (2) para nomes duplicados', async () => {
  const zip = serializeTampermonkeyBackup([record(), record({ id: 'id-2', source: SCRIPT_B })]);
  const parsed = await parseTampermonkeyBackup(zip);
  assert.equal(parsed.scripts.length, 2);
  assert.equal(parsed.scripts[0].filename, 'Alpha');
  assert.equal(parsed.scripts[1].filename, 'Alpha (2)');
});

test('parse ZIP com entrada deflate (metodo 8)', async () => {
  const encoder = new TextEncoder();
  const zip = makeZip([
    { name: 'Gamma.user.js', data: encoder.encode(SCRIPT_A.replace('Alpha', 'Gamma')), method: 8 },
    { name: 'Gamma.options.json', data: encoder.encode(JSON.stringify({ settings: { enabled: false, position: 7 }, meta: { uuid: 'u-1', file_url: 'https://x/g.user.js' } })) },
    { name: 'Gamma.storage.json', data: encoder.encode(JSON.stringify({ data: { k: 'sv' }, ts: 1 })) },
  ]);
  const parsed = await parseTampermonkeyBackup(zip);
  assert.equal(parsed.format, 'zip');
  assert.equal(parsed.scripts.length, 1);
  assert.equal(parsed.scripts[0].enabled, false);
  assert.equal(parsed.scripts[0].position, 7);
  assert.equal(parsed.scripts[0].uuid, 'u-1');
  assert.equal(parsed.scripts[0].downloadUrl, 'https://x/g.user.js');
  assert.deepEqual(parsed.scripts[0].values, { k: 'sv' });
  assert.equal(parsed.scripts[0].source.includes('@name         Gamma'), true);
});

test('parse JSON: source base64 e storage typed/raw', async () => {
  const b64 = bytesToBase64(new TextEncoder().encode(SCRIPT_A));
  const root = {
    scripts: [
      {
        filename: 'Alpha.user.js',
        source: `data:text/javascript;base64,${b64}`,
        options: { settings: { enabled: false, position: 3 }, meta: { file_url: 'https://example.com/a.user.js' } },
        storage: { data: { greeting: 'hello', count: 42 } },
      },
      {
        name: 'Beta',
        script: SCRIPT_B,
        enabled: true,
        values: { flag: true },
      },
    ],
  };
  const parsed = await parseTampermonkeyBackup(new TextEncoder().encode(JSON.stringify(root)));
  assert.equal(parsed.format, 'json');
  assert.equal(parsed.scripts.length, 2);
  assert.equal(parsed.scripts[0].source, SCRIPT_A);
  assert.equal(parsed.scripts[0].enabled, false);
  assert.equal(parsed.scripts[0].position, 3);
  assert.deepEqual(parsed.scripts[0].values, { greeting: 'shello', count: 'n42' });
  assert.equal(parsed.scripts[1].source, SCRIPT_B);
  assert.deepEqual(parsed.scripts[1].values, { flag: 'btrue' });
});

test('parse JSON array e objeto unico; entrada invalida vai para skipped', async () => {
  const parsed = await parseTampermonkeyBackup(new TextEncoder().encode(JSON.stringify([{ source: SCRIPT_A }, { source: 'sem bloco' }])));
  assert.equal(parsed.scripts.length, 1);
  assert.equal(parsed.skipped.length, 1);
  assert.equal(parsed.skipped[0].reason.includes('fonte'), true);
});

test('arquivos invalidos lancam erro claro', async () => {
  await assert.rejects(() => parseTampermonkeyBackup(new Uint8Array(0)), /Nenhum userscript/);
  await assert.rejects(() => parseTampermonkeyBackup(new TextEncoder().encode('nao json')), /JSON malformado/);
  await assert.rejects(() => parseTampermonkeyBackup(new TextEncoder().encode('{}')), /Nenhum userscript/);
  await assert.rejects(() => parseTampermonkeyBackup(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3])), /ZIP invalido/);
});
