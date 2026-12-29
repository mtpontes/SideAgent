// Store de userscripts em chrome.storage.local. Fonte de verdade (SW e efemero).
// ponytail: um objeto de registro + chaves por script; escritas serializadas por fila.

const REGISTRY_KEY = 'us:registry';

let queue = Promise.resolve();

function withLock(fn) {
  const p = queue.then(fn, fn);
  queue = p.catch(() => {});
  return p;
}

export function makeScriptId() {
  return crypto.randomUUID();
}

export function makeToken() {
  return crypto.randomUUID();
}

export function registrationId(id) {
  return `us-${id}`;
}

function fieldKey(id, field) {
  return `us:${id}:${field}`;
}

async function readRegistry() {
  const data = await chrome.storage.local.get(REGISTRY_KEY);
  const reg = data[REGISTRY_KEY];
  if (!reg || typeof reg !== 'object') return { order: [], entries: {} };
  return {
    order: Array.isArray(reg.order) ? reg.order : [],
    entries: reg.entries && typeof reg.entries === 'object' ? reg.entries : {},
  };
}

function defaultEntry(id, record, existing, now) {
  return {
    id,
    enabled: record.enabled ?? existing?.enabled ?? true,
    token: record.token ?? existing?.token ?? makeToken(),
    name: record.meta?.name ?? existing?.name ?? '',
    namespace: record.meta?.namespace ?? existing?.namespace ?? '',
    version: record.meta?.version ?? existing?.version ?? '',
    matches: Array.isArray(record.meta?.matches) ? record.meta.matches : (existing?.matches ?? []),
    lastInstallURL: record.lastInstallURL !== undefined
      ? record.lastInstallURL
      : (existing?.lastInstallURL ?? null),
    installedAt: existing?.installedAt ?? now,
    updatedAt: now,
    pendingUpdate: record.pendingUpdate !== undefined
      ? record.pendingUpdate
      : (existing?.pendingUpdate ?? null),
  };
}

export async function listSummaries() {
  const reg = await readRegistry();
  const ids = reg.order;
  if (!ids.length) return [];
  // entradas antigas podem nao ter "matches"; completa a partir do meta salvo
  const metaKeys = ids.map((id) => fieldKey(id, 'meta'));
  const data = await chrome.storage.local.get(metaKeys);
  return ids.map((id) => {
    const entry = reg.entries[id];
    const meta = data[fieldKey(id, 'meta')];
    return {
      ...entry,
      matches: Array.isArray(entry.matches) ? entry.matches : (meta?.matches || []),
    };
  });
}

export async function getRegistrySnapshot() {
  return readRegistry();
}

export async function getRecord(id) {
  const reg = await readRegistry();
  const entry = reg.entries[id];
  if (!entry) return null;
  const keys = [
    fieldKey(id, 'meta'),
    fieldKey(id, 'metaStr'),
    fieldKey(id, 'code'),
    fieldKey(id, 'requires'),
    fieldKey(id, 'resources'),
    fieldKey(id, 'values'),
  ];
  const data = await chrome.storage.local.get(keys);
  return {
    ...entry,
    meta: data[fieldKey(id, 'meta')] || null,
    metaStr: data[fieldKey(id, 'metaStr')] || '',
    code: data[fieldKey(id, 'code')] || '',
    requires: data[fieldKey(id, 'requires')] || {},
    resources: data[fieldKey(id, 'resources')] || {},
    values: data[fieldKey(id, 'values')] || {},
  };
}

export async function getEnabledRecords() {
  const reg = await readRegistry();
  const ids = reg.order.filter((id) => reg.entries[id]?.enabled !== false);
  if (!ids.length) return [];
  const keys = [];
  for (const id of ids) {
    keys.push(
      fieldKey(id, 'meta'),
      fieldKey(id, 'metaStr'),
      fieldKey(id, 'code'),
      fieldKey(id, 'requires'),
      fieldKey(id, 'resources'),
      fieldKey(id, 'values'),
    );
  }
  const data = await chrome.storage.local.get(keys);
  return ids.map((id) => {
    const entry = reg.entries[id];
    return {
      ...entry,
      meta: data[fieldKey(id, 'meta')] || null,
      metaStr: data[fieldKey(id, 'metaStr')] || '',
      code: data[fieldKey(id, 'code')] || '',
      requires: data[fieldKey(id, 'requires')] || {},
      resources: data[fieldKey(id, 'resources')] || {},
      values: data[fieldKey(id, 'values')] || {},
    };
  });
}

export async function findByIdentity(name, namespace) {
  const reg = await readRegistry();
  for (const id of reg.order) {
    const entry = reg.entries[id];
    if (!entry) continue;
    if ((entry.name || '') === (name || '') && (entry.namespace || '') === (namespace || '')) {
      return id;
    }
  }
  return null;
}

export async function saveScript(record) {
  return withLock(async () => {
    const reg = await readRegistry();
    const id = record.id || makeScriptId();
    const existing = reg.entries[id];
    const now = Date.now();
    const entry = defaultEntry(id, record, existing, now);
    const writes = {
      [fieldKey(id, 'meta')]: record.meta ?? null,
      [fieldKey(id, 'metaStr')]: record.metaStr ?? '',
      [fieldKey(id, 'code')]: record.code ?? '',
      [fieldKey(id, 'requires')]: record.requires ?? {},
      [fieldKey(id, 'resources')]: record.resources ?? {},
    };
    if (record.values !== undefined) {
      writes[fieldKey(id, 'values')] = record.values || {};
    } else if (!existing) {
      writes[fieldKey(id, 'values')] = {};
    }
    if (!existing) reg.order.push(id);
    reg.entries[id] = entry;
    writes[REGISTRY_KEY] = reg;
    await chrome.storage.local.set(writes);
    return { ...entry, id };
  });
}

export async function patchEntry(id, patch) {
  return withLock(async () => {
    const reg = await readRegistry();
    const entry = reg.entries[id];
    if (!entry) return null;
    reg.entries[id] = { ...entry, ...patch, updatedAt: Date.now() };
    await chrome.storage.local.set({ [REGISTRY_KEY]: reg });
    return reg.entries[id];
  });
}

export async function setEnabled(id, enabled) {
  return patchEntry(id, { enabled: Boolean(enabled) });
}

export async function deleteScript(id) {
  return withLock(async () => {
    const reg = await readRegistry();
    if (!reg.entries[id]) return false;
    delete reg.entries[id];
    reg.order = reg.order.filter((x) => x !== id);
    await chrome.storage.local.remove([
      fieldKey(id, 'meta'),
      fieldKey(id, 'metaStr'),
      fieldKey(id, 'code'),
      fieldKey(id, 'requires'),
      fieldKey(id, 'resources'),
      fieldKey(id, 'values'),
    ]);
    await chrome.storage.local.set({ [REGISTRY_KEY]: reg });
    return true;
  });
}

export async function setValues(id, values) {
  return withLock(async () => {
    await chrome.storage.local.set({ [fieldKey(id, 'values')]: values || {} });
  });
}

export async function setValueRaw(id, key, raw) {
  return withLock(async () => {
    const k = fieldKey(id, 'values');
    const data = await chrome.storage.local.get(k);
    const values = data[k] && typeof data[k] === 'object' ? { ...data[k] } : {};
    const oldRaw = values[key] ?? null;
    const newRaw = raw == null ? null : raw;
    if (newRaw == null) delete values[key];
    else values[key] = newRaw;
    if (oldRaw !== newRaw) await chrome.storage.local.set({ [k]: values });
    return { changed: oldRaw !== newRaw, oldRaw, newRaw };
  });
}

export async function clearValues(id) {
  return setValues(id, {});
}
