// Store de skills em chrome.storage.local: indice leve + registro completo por skill.
import { LIMITS } from '../shared/constants.js';

const INDEX_KEY = 'skills:index';

let queue = Promise.resolve();
function withLock(fn) {
  const p = queue.then(fn, fn);
  queue = p.catch(() => {});
  return p;
}

function recordKey(id) {
  return `skill:${id}`;
}

function makeId() {
  return crypto.randomUUID();
}

function now() {
  return Date.now();
}

async function readIndex() {
  const data = await chrome.storage.local.get(INDEX_KEY);
  const idx = data[INDEX_KEY];
  if (!idx || typeof idx !== 'object') return { order: [], entries: {} };
  return {
    order: Array.isArray(idx.order) ? idx.order : [],
    entries: idx.entries && typeof idx.entries === 'object' ? idx.entries : {},
  };
}

function indexEntry(record) {
  return {
    id: record.id,
    name: record.name,
    description: record.description,
    version: record.version || '',
    tags: record.tags || [],
    quickAction: Boolean(record.quickAction),
    origin: record.origin || 'user',
    enabled: record.enabled !== false,
    updatedAt: record.updatedAt,
    createdAt: record.createdAt,
    size: (record.body || '').length + Object.values(record.files || {}).reduce((sum, v) => sum + String(v).length, 0),
    warnings: record.warnings || 0,
  };
}

export async function listSkills() {
  const idx = await readIndex();
  return idx.order.map((id) => idx.entries[id]).filter(Boolean);
}

export async function getSkill(id) {
  const data = await chrome.storage.local.get(recordKey(id));
  return data[recordKey(id)] || null;
}

export async function getSkillByName(name) {
  const idx = await readIndex();
  const target = String(name || '').trim().toLowerCase();
  const id = idx.order.find((key) => String(idx.entries[key]?.name || '').trim().toLowerCase() === target);
  return id ? getSkill(id) : null;
}

export async function getEnabledSkills() {
  const summaries = await listSkills();
  const enabledIds = summaries.filter((s) => s.enabled !== false).map((s) => s.id);
  if (!enabledIds.length) return [];
  const data = await chrome.storage.local.get(enabledIds.map(recordKey));
  return enabledIds.map((id) => data[recordKey(id)]).filter(Boolean);
}

export async function saveSkill(value, { id = null, origin = 'user', sourceUrl = null, warnings = [] } = {}) {
  return withLock(async () => {
    const idx = await readIndex();
    const name = String(value.name || '').trim();
    const duplicate = idx.order.find((key) => key !== id && String(idx.entries[key]?.name || '').trim().toLowerCase() === name.toLowerCase());
    if (duplicate) throw new Error(`Ja existe uma skill chamada "${name}"`);
    let existing = id ? await getSkill(id) : null;
    if (id && !existing) throw new Error('Skill nao encontrada');
    if (!id && idx.order.length >= LIMITS.MAX_SKILLS) throw new Error(`Limite de ${LIMITS.MAX_SKILLS} skills atingido`);
    const ts = now();
    const skillId = id || makeId();
    const record = {
      id: skillId,
      name,
      description: value.description,
      version: value.version || '',
      author: value.author || '',
      tags: value.tags || [],
      allowedTools: value.allowedTools || [],
      quickAction: Boolean(value.quickAction),
      body: value.body || '',
      files: value.files || {},
      origin: origin || existing?.origin || 'user',
      enabled: existing ? existing.enabled !== false : true,
      sourceUrl: sourceUrl ?? existing?.sourceUrl ?? null,
      warnings: Array.isArray(warnings) ? warnings : (existing?.warnings || []),
      createdAt: existing?.createdAt || ts,
      updatedAt: ts,
      lastUsedAt: existing?.lastUsedAt || null,
      usageCount: existing?.usageCount || 0,
    };
    await chrome.storage.local.set({ [recordKey(skillId)]: record });
    if (!idx.entries[skillId]) idx.order.unshift(skillId);
    idx.entries[skillId] = indexEntry(record);
    await chrome.storage.local.set({ [INDEX_KEY]: idx });
    return record;
  });
}

export async function deleteSkill(id) {
  return withLock(async () => {
    const idx = await readIndex();
    if (!idx.entries[id]) throw new Error('Skill nao encontrada');
    delete idx.entries[id];
    idx.order = idx.order.filter((key) => key !== id);
    await chrome.storage.local.remove(recordKey(id));
    await chrome.storage.local.set({ [INDEX_KEY]: idx });
    return { id };
  });
}

export async function setSkillEnabled(id, enabled) {
  return withLock(async () => {
    const idx = await readIndex();
    if (!idx.entries[id]) throw new Error('Skill nao encontrada');
    const record = await getSkill(id);
    if (!record) throw new Error('Skill nao encontrada');
    record.enabled = Boolean(enabled);
    record.updatedAt = now();
    await chrome.storage.local.set({ [recordKey(id)]: record });
    idx.entries[id] = indexEntry(record);
    await chrome.storage.local.set({ [INDEX_KEY]: idx });
    return record;
  });
}

export async function setAllSkillsEnabled(enabled) {
  return withLock(async () => {
    const idx = await readIndex();
    if (!idx.order.length) return 0;
    const keys = idx.order.map(recordKey);
    const data = await chrome.storage.local.get(keys);
    const updates = {};
    for (const id of idx.order) {
      const rec = data[recordKey(id)];
      if (!rec) continue;
      rec.enabled = Boolean(enabled);
      rec.updatedAt = now();
      updates[recordKey(id)] = rec;
      idx.entries[id] = indexEntry(rec);
    }
    await chrome.storage.local.set({ ...updates, [INDEX_KEY]: idx });
    return idx.order.length;
  });
}

export async function touchSkillUsage(id) {
  try {
    return await withLock(async () => {
      const idx = await readIndex();
      const record = await getSkill(id);
      if (!record) return null;
      record.lastUsedAt = now();
      record.usageCount = (record.usageCount || 0) + 1;
      await chrome.storage.local.set({ [recordKey(id)]: record });
      if (idx.entries[id]) {
        idx.entries[id] = indexEntry(record);
        await chrome.storage.local.set({ [INDEX_KEY]: idx });
      }
      return record;
    });
  } catch {
    return null;
  }
}
