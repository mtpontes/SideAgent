// Registry de userscripts: reconcilia chrome.userScripts a partir do store.
// Unico ponto que chama register/update/unregister/configureWorld dos scripts gerenciados.
import {
  chooseWorld,
  mapRunAt,
  userScriptWorldId,
  scriptRegistrationId,
} from '../../core/userscript-config.js';
import { deriveChromeMatchPatterns } from '../../core/userscript-match.js';
import { resolveUpdateUrls } from '../../core/userscript-update.js';
import { buildScriptBundle, decodeGmValue } from '../../core/gm-shim.js';
import * as store from './store.js';

export const COMPANION_ID = 'sideagent-companion';
const RUNTIME_DIR = 'src/userscripts/runtime/';
const COMPANION_FILE = `${RUNTIME_DIR}companion.js`;
const USER_TRANSPORT_FILE = `${RUNTIME_DIR}user-script-transport.js`;
const MAIN_TRANSPORT_FILE = `${RUNTIME_DIR}main-transport.js`;
const MATCH_RUNTIME_FILE = `${RUNTIME_DIR}match-runtime.js`;
const WORLD_CSP = "script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src * 'unsafe-inline' data: blob:";

let reconcileQueue = Promise.resolve();
let refreshTimer = null;
let lastStatus = { ok: true, error: null };

export function isUserScriptsAvailable() {
  try {
    return Boolean(chrome.userScripts && chrome.userScripts.getScripts && chrome.userScripts.register);
  } catch {
    return false;
  }
}

export function getRegistryStatus() {
  return lastStatus;
}

const COMPANION_TOKEN_KEY = 'us:companionToken';

export async function ensureCompanion() {
  if (!isUserScriptsAvailable()) throw new Error('chrome.userScripts indisponivel');
  await chrome.userScripts.configureWorld({ csp: WORLD_CSP, messaging: true });
  const existing = await chrome.userScripts.getScripts({ ids: [COMPANION_ID] }).catch(() => []);
  if (existing && existing.length) return;
  const data = await chrome.storage.local.get(COMPANION_TOKEN_KEY);
  let token = data[COMPANION_TOKEN_KEY];
  if (!token) {
    token = store.makeToken();
    await chrome.storage.local.set({ [COMPANION_TOKEN_KEY]: token });
  }
  await chrome.userScripts.register([{
    id: COMPANION_ID,
    matches: ['<all_urls>'],
    allFrames: true,
    runAt: 'document_start',
    js: [
      { code: `globalThis.__sideagentCompanionToken = ${JSON.stringify(token)};` },
      { file: COMPANION_FILE },
    ],
  }]);
}

function decodedValues(rawValues) {
  const out = {};
  for (const [key, raw] of Object.entries(rawValues || {})) {
    const value = decodeGmValue(raw);
    if (value !== undefined) out[key] = value;
  }
  return out;
}

export function buildRegistration(record) {
  const meta = record.meta;
  if (!meta) throw new Error('Script sem metadata');
  const world = chooseWorld(meta);
  const derived = deriveChromeMatchPatterns(meta);
  const requires = (meta.requires || [])
    .map((url) => record.requires?.[url] || '')
    .filter((code) => code.trim());
  const matchCheck = derived.needsRuntimeCheck
    ? {
      matches: meta.matches || [],
      includes: meta.includes || [],
      excludes: meta.excludes || [],
      excludeMatches: meta.excludeMatches || [],
    }
    : undefined;
  const userCode = record.code || '';
  const updateUrls = resolveUpdateUrls(meta, record.lastInstallURL);
  const bundle = buildScriptBundle({
    meta,
    scriptId: record.id,
    token: record.token,
    values: decodedValues(record.values),
    resources: record.resources || {},
    requires,
    userCode,
    world,
    metaStr: record.metaStr || '',
    extensionVersion: chrome.runtime.getManifest().version,
    scriptWillUpdate: Boolean(updateUrls),
    matchCheck,
  });
  const js = [];
  js.push({ file: world === 'USER_SCRIPT' ? USER_TRANSPORT_FILE : MAIN_TRANSPORT_FILE });
  if (derived.needsRuntimeCheck) js.push({ file: MATCH_RUNTIME_FILE });
  js.push({ code: bundle });

  const descriptor = {
    id: scriptRegistrationId(record.id),
    matches: derived.patterns,
    allFrames: !meta.noframes,
    runAt: mapRunAt(meta),
    world,
    js,
  };
  if (world === 'USER_SCRIPT') descriptor.worldId = userScriptWorldId(record.id);
  return { descriptor, world, needsRuntimeCheck: derived.needsRuntimeCheck };
}

async function doReconcile() {
  if (!isUserScriptsAvailable()) {
    lastStatus = { ok: false, error: 'API userScripts indisponivel: ative "Allow User Scripts" nas detalhes da extensao' };
    return lastStatus;
  }
  try {
    await ensureCompanion();
    const records = await store.getEnabledRecords();
    const descriptors = [];
    const worlds = [];
    for (const record of records) {
      try {
        const { descriptor, world } = buildRegistration(record);
        descriptors.push(descriptor);
        if (world === 'USER_SCRIPT') {
          worlds.push(userScriptWorldId(record.id));
        }
      } catch (e) {
        console.warn('SideAgent: script ignorado no registro:', record.id, e);
      }
    }
    for (const worldId of worlds) {
      await chrome.userScripts.configureWorld({ worldId, csp: WORLD_CSP, messaging: true });
    }
    const existing = await chrome.userScripts.getScripts().catch(() => []);
    const managedIds = existing
      .map((s) => s.id)
      .filter((id) => id && id !== COMPANION_ID && id.startsWith('us-'));
    if (managedIds.length) {
      await chrome.userScripts.unregister({ ids: managedIds });
    }
    if (descriptors.length) {
      await chrome.userScripts.register(descriptors);
    }
    lastStatus = { ok: true, error: null };
    return { ok: true, count: descriptors.length };
  } catch (e) {
    lastStatus = { ok: false, error: String(e?.message || e) };
    console.warn('SideAgent: falha no reconcile de userscripts:', e);
    return lastStatus;
  }
}

export function reconcile() {
  const run = () => doReconcile();
  reconcileQueue = reconcileQueue.then(run, run);
  return reconcileQueue;
}

async function doRefreshSnapshots() {
  if (!isUserScriptsAvailable()) return;
  try {
    await ensureCompanion();
    const records = await store.getEnabledRecords();
    if (!records.length) return;
    const descriptors = [];
    for (const record of records) {
      try {
        const { descriptor, world } = buildRegistration(record);
        descriptors.push(descriptor);
        if (world === 'USER_SCRIPT') {
          await chrome.userScripts.configureWorld({
            worldId: userScriptWorldId(record.id),
            csp: WORLD_CSP,
            messaging: true,
          });
        }
      } catch (e) {
        console.warn('SideAgent: snapshot ignorado:', record.id, e);
      }
    }
    if (!descriptors.length) return;
    // update em lote na ordem desejada (update() reposiciona scripts no Chrome)
    await chrome.userScripts.update(descriptors);
  } catch (e) {
    await reconcile();
  }
}

export function scheduleSnapshotRefresh() {
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    const run = () => doRefreshSnapshots();
    reconcileQueue = reconcileQueue.then(run, run);
  }, 200);
}

export function cancelSnapshotRefresh() {
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = null;
}
