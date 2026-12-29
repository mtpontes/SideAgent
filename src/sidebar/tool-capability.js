// Cache persistido de tool calling por provider/modelo e probe minimo.
import {
  capabilityKey, normalizeCapabilityMap, PROBE_TOOL, PROBE_MESSAGES,
  classifyProbeResponse, classifyCapabilityError,
} from '../core/tool-capability.js';

const CAP_KEY = 'toolCapabilities';
let queue = Promise.resolve();

function withLock(fn) {
  const p = queue.then(fn, fn);
  queue = p.catch(() => {});
  return p;
}

async function readMap() {
  try {
    const data = await chrome.storage.local.get(CAP_KEY);
    return normalizeCapabilityMap(data[CAP_KEY]);
  } catch {
    return {};
  }
}

export async function getCapability(providerId, model, endpoint = '') {
  const map = await readMap();
  return map[capabilityKey(providerId, model, endpoint)] || null;
}

export async function getCapabilityMap() {
  return readMap();
}

export async function setCapability(providerId, model, endpoint, record) {
  return withLock(async () => {
    const map = await readMap();
    const key = capabilityKey(providerId, model, endpoint);
    map[key] = {
      ...record,
      providerId,
      model,
      testedAt: record.testedAt || Date.now(),
    };
    await chrome.storage.local.set({ [CAP_KEY]: map });
    return map[key];
  });
}

export async function clearCapability(providerId, model, endpoint = '') {
  return withLock(async () => {
    const map = await readMap();
    delete map[capabilityKey(providerId, model, endpoint)];
    await chrome.storage.local.set({ [CAP_KEY]: map });
  });
}

export async function probeToolCalling(provider, model, { endpoint = '', force = false } = {}) {
  if (!force) {
    const cached = await getCapability(provider.id, model, endpoint);
    if (cached) return { ...cached, cached: true };
  }
  let lastReason = 'no_tool_use';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await provider.chat(PROBE_MESSAGES, model, {
        tools: [PROBE_TOOL],
        maxTokens: 128,
      });
      const verdict = classifyProbeResponse(res);
      if (verdict.supported) {
        return setCapability(provider.id, model, endpoint, {
          supported: true,
          source: 'probe',
          reason: verdict.reason,
          error: null,
        });
      }
      lastReason = verdict.reason;
    } catch (e) {
      const verdict = classifyCapabilityError(e);
      if (verdict.supported === false) {
        return setCapability(provider.id, model, endpoint, {
          supported: false,
          source: 'probe',
          reason: verdict.reason,
          error: verdict.error || null,
        });
      }
      return {
        supported: null,
        source: 'probe',
        reason: verdict.reason,
        error: verdict.error || String(e?.message || e),
        testedAt: Date.now(),
      };
    }
  }
  return setCapability(provider.id, model, endpoint, {
    supported: false,
    source: 'probe',
    reason: lastReason,
    error: 'Modelo respondeu texto sem chamar a ferramenta de teste',
  });
}

export async function markRuntimeToolUse(providerId, model, endpoint = '') {
  const existing = await getCapability(providerId, model, endpoint);
  if (existing?.supported === true) return existing;
  return setCapability(providerId, model, endpoint, {
    supported: true,
    source: 'runtime',
    reason: 'tool_use',
    error: null,
  });
}

export async function markRuntimeToolsUnsupported(providerId, model, endpoint = '', error = null) {
  return setCapability(providerId, model, endpoint, {
    supported: false,
    source: 'runtime',
    reason: 'api_rejected_tools',
    error: error || null,
  });
}
