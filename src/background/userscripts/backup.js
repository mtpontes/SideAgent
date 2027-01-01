// Importacao/exportacao de backup compativel com Tampermonkey.
import {
  parseTampermonkeyBackup,
  serializeTampermonkeyBackup,
  base64ToBytes,
  bytesToBase64,
  sanitizeBackupFilename,
  BACKUP_LIMITS,
} from '../../core/userscript-backup.js';
import { parseAndValidate, fetchDependencies } from './installer.js';
import * as store from './store.js';
import { reconcile } from './registry.js';

function decodeBytes(dataBase64) {
  const bytes = base64ToBytes(dataBase64);
  if (bytes.length === 0) throw new Error('Backup vazio');
  if (bytes.length > BACKUP_LIMITS.MAX_BACKUP_BYTES) {
    throw new Error('Backup excede o limite de 10 MB');
  }
  return bytes;
}

async function collect(dataBase64) {
  const bytes = decodeBytes(dataBase64);
  const parsed = await parseTampermonkeyBackup(bytes);
  const items = [];
  const skipped = [...(parsed.skipped || [])];
  for (const script of parsed.scripts) {
    const validation = parseAndValidate(script.source);
    if (validation.errors.length || !validation.meta) {
      skipped.push({
        name: script.filename || `script ${items.length + skipped.length + 1}`,
        reason: validation.errors.join('; ') || 'Metadata invalida',
      });
      continue;
    }
    const meta = validation.meta;
    const existingId = await store.findByIdentity(meta.name, meta.namespace);
    items.push({
      source: script.source,
      meta,
      metaStr: validation.metaStr,
      enabled: script.enabled !== false,
      position: script.position ?? null,
      values: script.values || {},
      hasStorage: Boolean(script.hasStorage),
      hasOptions: Boolean(script.hasOptions),
      downloadUrl: script.downloadUrl || null,
      uuid: script.uuid ?? null,
      existingId,
      warnings: Array.isArray(validation.warnings) ? validation.warnings : [],
    });
  }
  return { format: parsed.format, items, skipped };
}

export async function previewBackup({ dataBase64, fileName = '' } = {}) {
  const { format, items, skipped } = await collect(dataBase64);
  const scripts = items.map((item, index) => ({
    index,
    name: item.meta.name || '(sem nome)',
    namespace: item.meta.namespace || '',
    version: item.meta.version || '',
    enabled: item.enabled,
    matches: Array.isArray(item.meta.matches) ? item.meta.matches : [],
    grants: Array.isArray(item.meta.grants) ? item.meta.grants : [],
    valuesCount: Object.keys(item.values || {}).length,
    conflict: Boolean(item.existingId),
    warnings: item.warnings || [],
  }));
  const conflicts = scripts.filter((s) => s.conflict).length;
  return {
    format,
    fileName: String(fileName || ''),
    scripts,
    skipped,
    counts: {
      total: scripts.length,
      fresh: Math.max(0, scripts.length - conflicts - skipped.length),
      conflicts,
      skipped: skipped.length,
    },
  };
}

export async function importBackup({ dataBase64, fileName = '', policy = 'skip' } = {}) {
  if (!['skip', 'overwrite', 'copy'].includes(policy)) {
    throw new Error('Politica de conflito invalida: ' + policy);
  }
  const { items, skipped } = await collect(dataBase64);
  let imported = 0;
  let updated = 0;
  let copied = 0;
  for (const item of items) {
    if (item.existingId && policy === 'skip') {
      skipped.push({ name: item.meta.name || item.meta.namespace || 'script', reason: 'ja instalado (conflito)' });
      continue;
    }
    const hadConflict = Boolean(item.existingId);
    const targetId = policy === 'copy' ? null : item.existingId;
    const existing = targetId ? await store.getRecord(targetId) : null;
    let deps;
    try {
      deps = await fetchDependencies(item.meta, item.downloadUrl || existing?.lastInstallURL || null);
    } catch (e) {
      skipped.push({ name: item.meta.name || 'script', reason: String(e?.message || e) });
      continue;
    }
    const values = existing && !item.hasStorage ? (existing.values || {}) : item.values;
    const enabled = existing && !item.hasOptions ? existing.enabled !== false : item.enabled !== false;
    await store.saveScript({
      id: targetId || undefined,
      meta: item.meta,
      metaStr: item.metaStr,
      code: item.source,
      requires: deps.requires,
      resources: deps.resources,
      lastInstallURL: item.downloadUrl || existing?.lastInstallURL || null,
      enabled,
      token: existing?.token,
      values,
      pendingUpdate: null,
    });
    if (hadConflict && policy === 'copy') copied += 1;
    else if (existing && targetId) updated += 1;
    else imported += 1;
  }
  const registry = await reconcile();
  return { imported, updated, copied, skipped, registry };
}

export async function exportBackup() {
  const summaries = await store.listSummaries();
  if (!summaries.length) throw new Error('Nenhum userscript para exportar');
  const records = await Promise.all(summaries.map((s) => store.getRecord(s.id)));
  const present = records.filter(Boolean);
  const mapped = present.map((record, index) => ({
    id: record.id,
    meta: record.meta || {},
    source: record.code || '',
    enabled: record.enabled !== false,
    position: index,
    values: record.values || {},
    lastInstallURL: record.lastInstallURL || null,
    installedAt: record.installedAt,
    updatedAt: record.updatedAt,
  }));
  const bytes = serializeTampermonkeyBackup(mapped);
  const date = new Date().toISOString().slice(0, 10);
  return {
    fileName: `sideagent-tampermonkey-backup-${date}.zip`,
    base64: bytesToBase64(bytes),
    count: mapped.length,
  };
}

export async function exportScript({ id } = {}) {
  const record = await store.getRecord(String(id));
  if (!record) throw new Error('Script nao encontrado');
  const name = record.meta?.name || record.name || 'script';
  return {
    fileName: `${sanitizeBackupFilename(name)}.user.js`,
    source: record.code || '',
  };
}
