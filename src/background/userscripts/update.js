// Checks de update dos userscripts (chrome.alarms) e aplicacao confirmada na UI.
import { parseUserscriptMeta } from '../../core/userscript-meta.js';
import { compareVersion } from '../../core/userscript-version.js';
import { resolveUpdateUrls } from '../../core/userscript-update.js';
import * as store from './store.js';
import { reconcile } from './registry.js';
import { fetchDependencies, fetchSourceFromUrl, parseAndValidate } from './installer.js';
import { diffLines, serializeDiff } from '../../core/userscript-diff.js';

export const UPDATE_ALARM = 'sideagent-userscript-update';

export async function checkForUpdate(id) {
  const record = await store.getRecord(id);
  if (!record) throw new Error('Script nao encontrado');
  const meta = record.meta;
  const urls = resolveUpdateUrls(meta, record.lastInstallURL);
  if (!urls) return { ok: true, available: false };
  const { source } = await fetchSourceFromUrl(urls.updateURL);
  const parsed = parseUserscriptMeta(source);
  if (!parsed.meta || !parsed.meta.version) throw new Error('Metadata remota invalida');
  const available = compareVersion(parsed.meta.version, meta.version) > 0;
  const pendingUpdate = available ? {
    version: parsed.meta.version,
    updateURL: urls.updateURL,
    downloadURL: urls.downloadURL,
    checkedAt: Date.now(),
    sourceChanged: Boolean(record.lastInstallURL && urls.downloadURL !== record.lastInstallURL),
  } : null;
  await store.patchEntry(id, { pendingUpdate });
  return {
    ok: true,
    available,
    version: parsed.meta.version,
    currentVersion: meta.version,
    pendingUpdate,
  };
}

async function fetchRemoteParsed(urls) {
  const { source } = await fetchSourceFromUrl(urls.downloadURL);
  const parsed = parseAndValidate(source);
  if (parsed.errors.length || !parsed.meta) {
    throw new Error(parsed.errors.join('; ') || 'Metadata remota invalida');
  }
  return { source, parsed };
}

export async function getScriptDiff(id) {
  const record = await store.getRecord(id);
  if (!record) throw new Error('Script nao encontrado');
  const meta = record.meta;
  const urls = resolveUpdateUrls(meta, record.lastInstallURL);
  if (!urls) throw new Error('Script sem URL de update');
  const { source, parsed } = await fetchRemoteParsed(urls);
  const serialized = serializeDiff(diffLines(record.code || '', source));
  return {
    ok: true,
    id,
    available: compareVersion(parsed.meta.version, meta.version) > 0,
    currentVersion: meta.version,
    newVersion: parsed.meta.version,
    currentSize: String(record.code || '').length,
    newSize: source.length,
    added: serialized.added,
    removed: serialized.removed,
    changed: serialized.changed,
    diff: serialized.text,
    truncated: serialized.truncated,
  };
}

export async function applyUpdate(id) {
  const record = await store.getRecord(id);
  if (!record) throw new Error('Script nao encontrado');
  const meta = record.meta;
  const urls = resolveUpdateUrls(meta, record.lastInstallURL);
  if (!urls) throw new Error('Script sem URL de update');
  const { source, parsed } = await fetchRemoteParsed(urls);
  if (compareVersion(parsed.meta.version, meta.version) <= 0) {
    throw new Error('Nao ha versao mais nova para aplicar');
  }
  const deps = await fetchDependencies(parsed.meta, urls.downloadURL);
  await store.saveScript({
    id,
    meta: parsed.meta,
    metaStr: parsed.metaStr,
    code: source,
    requires: deps.requires,
    resources: deps.resources,
    lastInstallURL: record.lastInstallURL || urls.downloadURL,
    enabled: record.enabled !== false,
    token: record.token,
    values: record.values,
    pendingUpdate: null,
  });
  const reg = await reconcile();
  return { ok: true, id, version: parsed.meta.version, warnings: parsed.warnings, registry: reg };
}

export async function checkAllUpdates() {
  const summaries = await store.listSummaries();
  const results = [];
  for (const summary of summaries) {
    if (summary.enabled === false) continue;
    try {
      const res = await checkForUpdate(summary.id);
      if (res.available) results.push({ id: summary.id, name: summary.name, ...res });
    } catch (e) {
      results.push({ id: summary.id, name: summary.name, error: String(e?.message || e) });
    }
  }
  return results;
}

export async function initUpdateAlarm() {
  if (!chrome.alarms) return;
  try {
    await chrome.alarms.create(UPDATE_ALARM, { periodInMinutes: 360 });
  } catch {
    try { chrome.alarms.create(UPDATE_ALARM, { periodInMinutes: 360 }); } catch { /* ignore */ }
  }
}

if (typeof chrome !== 'undefined' && chrome.alarms?.onAlarm) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name !== UPDATE_ALARM) return;
    checkAllUpdates().catch((e) => console.warn('SideAgent: checkAllUpdates falhou:', e));
  });
}
