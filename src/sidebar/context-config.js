// Configuracao local do gerenciamento de contexto por modelo (flag + overrides).
import { normalizeModelOverride } from '../core/model-context.js';

export const CONTEXT_BUDGET_KEY = 'ui:contextBudget';
const OVERRIDES_KEY = 'context:modelOverrides';

let overrides = {};
let loaded = false;

function modelKey(providerId, modelId) {
  return `${String(providerId || '')}::${String(modelId || '')}`;
}

function sanitizeOverrides(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [key, value] of Object.entries(raw)) {
    const norm = normalizeModelOverride(value);
    if (norm) out[key] = norm;
  }
  return out;
}

export async function initContextConfig() {
  let enabled = false;
  try {
    const data = await chrome.storage.local.get([CONTEXT_BUDGET_KEY, OVERRIDES_KEY]);
    enabled = data[CONTEXT_BUDGET_KEY] === true;
    overrides = sanitizeOverrides(data[OVERRIDES_KEY]);
  } catch {
    enabled = false;
    overrides = {};
  }
  loaded = true;
  return { enabled, overrides: { ...overrides } };
}

export function isContextConfigLoaded() { return loaded; }
export function listModelOverrides() { return { ...overrides }; }

export function getModelOverride(providerId, modelId) {
  return normalizeModelOverride(overrides[modelKey(providerId, modelId)]);
}

export async function setContextBudgetEnabled(enabled) {
  await chrome.storage.local.set({ [CONTEXT_BUDGET_KEY]: Boolean(enabled) });
  return Boolean(enabled);
}

export async function saveModelOverride(providerId, modelId, patch) {
  const key = modelKey(providerId, modelId);
  const norm = normalizeModelOverride(patch);
  if (norm) overrides[key] = norm;
  else delete overrides[key];
  await chrome.storage.local.set({ [OVERRIDES_KEY]: overrides });
  return norm;
}

export async function removeModelOverride(providerId, modelId) {
  delete overrides[modelKey(providerId, modelId)];
  await chrome.storage.local.set({ [OVERRIDES_KEY]: overrides });
}
