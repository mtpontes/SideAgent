// Mapeia tools de userscript do agente para comandos US_CMD do background.
import { chooseWorld } from '../core/userscript-config.js';
import { MSG } from '../shared/constants.js';

const TOOL_ACTIONS = {
  get_scripts: 'list',
  get_script: 'get',
  create_script: 'install',
  update_script: 'save',
  delete_script: 'delete',
  toggle_script: 'toggle',
  check_update: 'checkUpdate',
  apply_update: 'applyUpdate',
  get_script_diff: 'getScriptDiff',
  get_script_logs: 'logs',
};

export function isUserscriptTool(name) {
  return Object.prototype.hasOwnProperty.call(TOOL_ACTIONS, name);
}

function parseArgs(toolCall) {
  const raw = toolCall?.function?.arguments;
  if (raw == null) return {};
  if (typeof raw === 'string') {
    try { return JSON.parse(raw || '{}'); } catch { return {}; }
  }
  return raw;
}

export function toolCallToUsCommand(toolCall) {
  const name = toolCall?.function?.name;
  if (!isUserscriptTool(name)) throw new Error(`Tool nao e de userscript: ${name}`);
  const args = parseArgs(toolCall);
  switch (name) {
    case 'get_scripts':
      return { action: 'list', payload: {} };
    case 'get_script':
      if (!args.id) throw new Error('get_script requer id');
      return { action: 'get', payload: { id: String(args.id) } };
    case 'create_script':
      if (typeof args.code !== 'string' || !args.code.trim()) throw new Error('create_script requer code');
      return { action: 'install', payload: { source: args.code, url: null } };
    case 'update_script':
      if (!args.id) throw new Error('update_script requer id');
      if (typeof args.code !== 'string' || !args.code.trim()) throw new Error('update_script requer code');
      return { action: 'save', payload: { id: String(args.id), source: args.code } };
    case 'delete_script':
      if (!args.id) throw new Error('delete_script requer id');
      return { action: 'delete', payload: { id: String(args.id) } };
    case 'toggle_script':
      if (!args.id) throw new Error('toggle_script requer id');
      return { action: 'toggle', payload: { id: String(args.id), enabled: Boolean(args.enabled) } };
    case 'check_update':
      if (!args.id) throw new Error('check_update requer id');
      return { action: 'checkUpdate', payload: { id: String(args.id) } };
    case 'apply_update':
      if (!args.id) throw new Error('apply_update requer id');
      return { action: 'applyUpdate', payload: { id: String(args.id) } };
    case 'get_script_diff':
      if (!args.id) throw new Error('get_script_diff requer id');
      return { action: 'getScriptDiff', payload: { id: String(args.id) } };
    case 'get_script_logs': {
      const payload = {};
      if (args.scriptId != null) payload.scriptId = String(args.scriptId);
      if (args.limit != null) payload.limit = Number(args.limit);
      return { action: 'logs', payload };
    }
    default:
      throw new Error(`Tool nao suportada: ${name}`);
  }
}

export function normalizeUserscriptToolResult(toolName, res) {
  if (!res) return { success: false, error: 'Sem resposta do background' };
  if (res.ok === false) return { success: false, error: res.error || 'Falha no comando de userscript' };
  switch (toolName) {
    case 'get_scripts':
      return {
        success: true,
        scripts: (res.scripts || []).map((s) => ({
          id: s.id,
          name: s.name,
          namespace: s.namespace,
          version: s.version,
          matches: s.matches || [],
          enabled: s.enabled !== false,
          pendingUpdate: s.pendingUpdate
            ? { version: s.pendingUpdate.version, sourceChanged: Boolean(s.pendingUpdate.sourceChanged) }
            : null,
        })),
      };
    case 'get_script': {
      const script = res.script || {};
      const meta = script.meta || {};
      return {
        success: true,
        id: script.id,
        name: meta.name || script.name || '',
        namespace: meta.namespace || script.namespace || '',
        version: meta.version || script.version || '',
        description: meta.description || null,
        world: chooseWorld(meta),
        runAt: meta.runAt || 'document-idle',
        matches: meta.matches || [],
        includes: meta.includes || [],
        excludes: meta.excludes || [],
        grants: meta.grants || [],
        connects: meta.connects || [],
        requires: meta.requires || [],
        resources: Object.keys(meta.resources || {}),
        enabled: script.enabled !== false,
        code: script.code || '',
      };
    }
    case 'create_script':
      return {
        success: true,
        id: res.id,
        name: res.name || null,
        version: res.version || null,
        updated: Boolean(res.updated),
        warnings: res.warnings || [],
      };
    case 'update_script':
      return {
        success: true,
        id: res.id,
        name: res.name || null,
        version: res.version || null,
        warnings: res.warnings || [],
      };
    case 'delete_script':
      return { success: true, id: res.id };
    case 'toggle_script':
      return { success: true, id: res.id, enabled: Boolean(res.enabled) };
    case 'check_update':
      return {
        success: true,
        available: Boolean(res.available),
        version: res.version || null,
        currentVersion: res.currentVersion || null,
        pendingUpdate: res.pendingUpdate || null,
      };
    case 'apply_update':
      return {
        success: true,
        id: res.id,
        version: res.version || null,
        warnings: res.warnings || [],
      };
    case 'get_script_diff':
      return {
        success: true,
        id: res.id,
        available: Boolean(res.available),
        currentVersion: res.currentVersion || null,
        newVersion: res.newVersion || null,
        currentSize: Number(res.currentSize) || 0,
        newSize: Number(res.newSize) || 0,
        added: Number(res.added) || 0,
        removed: Number(res.removed) || 0,
        changed: Number(res.changed) || 0,
        diff: res.diff || '',
        truncated: Boolean(res.truncated),
      };
    case 'get_script_logs':
      return { success: true, logs: res.logs || [] };
    default:
      return { success: false, error: `Tool nao suportada: ${toolName}` };
  }
}

export async function executeUserscriptTool(toolCall, tabId = null) {
  const toolName = toolCall?.function?.name;
  try {
    const { action, payload } = toolCallToUsCommand(toolCall);
    if (action === 'logs' && tabId != null) payload.tabId = tabId;
    const res = await chrome.runtime.sendMessage({ type: MSG.US_CMD, action, ...payload });
    return normalizeUserscriptToolResult(toolName, res);
  } catch (e) {
    return { success: false, error: String(e?.message || e) };
  }
}
