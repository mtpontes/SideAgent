// Comandos da sidebar para o gerenciador de userscripts.
import { decodeGmValue } from '../../core/gm-shim.js';
import * as store from './store.js';
import { reconcile, getRegistryStatus, isUserScriptsAvailable } from './registry.js';
import { installScript, saveScriptSource, fetchSourceFromUrl } from './installer.js';
import { checkForUpdate, applyUpdate, checkAllUpdates, getScriptDiff } from './update.js';
import { previewBackup, importBackup, exportBackup, exportScript } from './backup.js';
import { listMenuCommands, invokeMenuCommand, getLogs } from './bridge.js';

function decodedValues(rawValues) {
  const out = {};
  for (const [key, raw] of Object.entries(rawValues || {})) {
    out[key] = decodeGmValue(raw);
  }
  return out;
}

async function dispatch(msg) {
  const action = String(msg?.action || '');
  switch (action) {
    case 'list': {
      const scripts = await store.listSummaries();
      const data = await chrome.storage.local.get('us:autoIntercept');
      return {
        ok: true,
        scripts,
        available: isUserScriptsAvailable(),
        registry: getRegistryStatus(),
        autoIntercept: data['us:autoIntercept'] !== false,
      };
    }
    case 'get': {
      const record = await store.getRecord(String(msg.id));
      if (!record) return { ok: false, error: 'Script nao encontrado' };
      return { ok: true, script: { ...record, values: decodedValues(record.values) } };
    }
    case 'fetch': {
      const res = await fetchSourceFromUrl(String(msg.url || ''));
      return { ok: true, ...res };
    }
    case 'install': {
      const res = await installScript({ source: String(msg.source || ''), url: msg.url || null });
      return { ok: true, ...res };
    }
    case 'save': {
      const res = await saveScriptSource({ id: String(msg.id), source: String(msg.source || '') });
      return { ok: true, ...res };
    }
    case 'delete': {
      const id = String(msg.id);
      const ok = await store.deleteScript(id);
      const reg = await reconcile();
      return { ok, registry: reg, error: ok ? null : 'Script nao encontrado' };
    }
    case 'toggle': {
      const id = String(msg.id);
      const entry = await store.setEnabled(id, Boolean(msg.enabled));
      if (!entry) return { ok: false, error: 'Script nao encontrado' };
      const reg = await reconcile();
      return { ok: true, enabled: entry.enabled, registry: reg };
    }
    case 'checkUpdate': {
      const res = await checkForUpdate(String(msg.id));
      return { ok: true, ...res };
    }
    case 'checkAllUpdates': {
      const updates = await checkAllUpdates();
      return { ok: true, updates };
    }
    case 'applyUpdate': {
      const res = await applyUpdate(String(msg.id));
      return { ok: true, ...res };
    }
    case 'getScriptDiff': {
      const res = await getScriptDiff(String(msg.id));
      return { ok: true, ...res };
    }
    case 'getValues': {
      const record = await store.getRecord(String(msg.id));
      if (!record) return { ok: false, error: 'Script nao encontrado' };
      return { ok: true, values: decodedValues(record.values) };
    }
    case 'clearValues': {
      const id = String(msg.id);
      const record = await store.getRecord(id);
      if (!record) return { ok: false, error: 'Script nao encontrado' };
      await store.clearValues(id);
      await reconcile();
      return { ok: true };
    }
    case 'menuCommands': {
      const tabId = Number(msg.tabId);
      if (!Number.isFinite(tabId)) return { ok: true, commands: [] };
      return { ok: true, commands: listMenuCommands(tabId) };
    }
    case 'invokeMenuCommand': {
      const ok = invokeMenuCommand(String(msg.scriptId), Number(msg.tabId), String(msg.id));
      return { ok, error: ok ? null : 'Comando de menu nao encontrado' };
    }
    case 'logs': {
      return {
        ok: true,
        logs: getLogs({
          tabId: msg.tabId != null ? Number(msg.tabId) : null,
          scriptId: msg.scriptId != null ? String(msg.scriptId) : null,
          limit: msg.limit,
        }),
      };
    }
    case 'getAutoIntercept': {
      const data = await chrome.storage.local.get('us:autoIntercept');
      return { ok: true, enabled: data['us:autoIntercept'] !== false };
    }
    case 'setAutoIntercept': {
      const enabled = Boolean(msg.enabled);
      await chrome.storage.local.set({ 'us:autoIntercept': enabled });
      return { ok: true, enabled };
    }
    case 'backupPreview': {
      const res = await previewBackup({ dataBase64: msg.dataBase64, fileName: msg.fileName });
      return { ok: true, ...res };
    }
    case 'backupImport': {
      const res = await importBackup({
        dataBase64: msg.dataBase64,
        fileName: msg.fileName,
        policy: msg.policy,
      });
      return { ok: true, ...res };
    }
    case 'backupExport': {
      const res = await exportBackup();
      return { ok: true, ...res };
    }
    case 'exportScript': {
      const res = await exportScript({ id: String(msg.id) });
      return { ok: true, ...res };
    }
    default:
      return { ok: false, error: `Acao desconhecida: ${action}` };
  }
}

export async function handleUsCommand(msg) {
  try {
    return await dispatch(msg);
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
}
