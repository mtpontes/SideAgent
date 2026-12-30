// Store de configuracao dos providers (storage.local + segredos opcionais em storage.session).
import { getProviderDefinition } from './registry.js';
import { normalizeProviderConfig, normalizeProviderHeaders, normalizeTimeout } from '../core/provider-config.js';
import { normalizeRateLimit } from '../core/rate-limiter.js';

const CONFIG_KEY = 'providers:config';
const SESSION_KEY = 'providers:sessionSecrets';
const LAST_KEY = 'providers:last';

let configs = {};
let sessionSecrets = {};
let lastUsed = { providerId: '', model: '' };
let loaded = false;
let listening = false;

async function readLocal(key, fallback) {
  try {
    const data = await chrome.storage.local.get(key);
    const value = data[key];
    return value && typeof value === 'object' ? value : fallback;
  } catch { return fallback; }
}

async function readSession() {
  try {
    if (!chrome.storage.session?.get) return {};
    const data = await chrome.storage.session.get(SESSION_KEY);
    return data[SESSION_KEY] && typeof data[SESSION_KEY] === 'object' ? data[SESSION_KEY] : {};
  } catch { return {}; }
}

async function writeLocal(patch) {
  try { await chrome.storage.local.set(patch); } catch { /* ignore */ }
}

async function writeSessionSecrets() {
  try {
    if (chrome.storage.session?.set) await chrome.storage.session.set({ [SESSION_KEY]: sessionSecrets });
  } catch { /* ignore */ }
}

export async function initProviderConfig() {
  configs = await readLocal(CONFIG_KEY, {});
  sessionSecrets = await readSession();
  lastUsed = await readLocal(LAST_KEY, { providerId: '', model: '' });
  loaded = true;
  if (!listening && typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
    listening = true;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && CONFIG_KEY in changes) {
        configs = changes[CONFIG_KEY].newValue && typeof changes[CONFIG_KEY].newValue === 'object' ? changes[CONFIG_KEY].newValue : {};
      }
      if (area === 'local' && LAST_KEY in changes) {
        lastUsed = changes[LAST_KEY].newValue || { providerId: '', model: '' };
      }
      if (area === 'session' && SESSION_KEY in changes) {
        sessionSecrets = changes[SESSION_KEY].newValue && typeof changes[SESSION_KEY].newValue === 'object' ? changes[SESSION_KEY].newValue : {};
      }
    });
  }
  return { configs, sessionSecrets, lastUsed };
}

export async function refreshProviderConfig() {
  if (!loaded) return initProviderConfig();
  configs = await readLocal(CONFIG_KEY, {});
  sessionSecrets = await readSession();
  return { configs, sessionSecrets, lastUsed };
}

export function getProviderConfig(id) {
  const def = getProviderDefinition(id);
  const raw = configs[id] || {};
  const sessionKey = sessionSecrets[id] || '';
  return normalizeProviderConfig(def, raw, sessionKey);
}

export function getRawProviderConfig(id) {
  return configs[id] || {};
}

export async function saveProviderConfig(id, patch = {}, { rememberKey = true } = {}) {
  const def = getProviderDefinition(id);
  const prev = configs[id] || {};
  const next = { ...prev };
  if (patch.baseUrl !== undefined) next.baseUrl = String(patch.baseUrl || '').trim();
  if (patch.headers !== undefined) next.headers = normalizeProviderHeaders(patch.headers);
  if (patch.defaultModel !== undefined) next.defaultModel = String(patch.defaultModel || '').trim();
  if (patch.timeoutMs !== undefined) next.timeoutMs = normalizeTimeout(patch.timeoutMs, def.defaults?.timeoutMs || 30000);
  if (patch.rateLimit !== undefined) next.rateLimit = normalizeRateLimit({ ...(prev.rateLimit || {}), ...(patch.rateLimit || {}) }, { local: Boolean(def.local) });
  if (patch.preset !== undefined) next.preset = String(patch.preset || '');
  if (patch.apiKey !== undefined) {
    const key = String(patch.apiKey || '').trim();
    if (key) {
      if (rememberKey) {
        next.apiKey = key;
        delete sessionSecrets[id];
      } else {
        delete next.apiKey;
        sessionSecrets[id] = key;
      }
    } else if (rememberKey) {
      delete next.apiKey;
      delete sessionSecrets[id];
    }
  }
  configs[id] = next;
  await writeLocal({ [CONFIG_KEY]: configs });
  if (patch.apiKey !== undefined) await writeSessionSecrets();
  return getProviderConfig(id);
}

export async function removeProviderKey(id) {
  const prev = configs[id] || {};
  const next = { ...prev };
  delete next.apiKey;
  configs[id] = next;
  delete sessionSecrets[id];
  await writeLocal({ [CONFIG_KEY]: configs });
  await writeSessionSecrets();
  return getProviderConfig(id);
}

export async function resetProviderConfig(id) {
  delete configs[id];
  delete sessionSecrets[id];
  await writeLocal({ [CONFIG_KEY]: configs });
  await writeSessionSecrets();
  return getProviderConfig(id);
}

export async function getLastProviderModel() {
  return { ...lastUsed };
}

export async function saveLastProviderModel(providerId, model) {
  lastUsed = { providerId: String(providerId || ''), model: String(model || '') };
  await writeLocal({ [LAST_KEY]: lastUsed });
  return lastUsed;
}

export function isProviderConfigLoaded() {
  return loaded;
}
