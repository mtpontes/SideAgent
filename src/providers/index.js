// Registry de providers: metadados locais-first, config persistida e adapters.
import { PROVIDER_DEFINITIONS, getProviderDefinition, presetById } from './registry.js';
import {
  initProviderConfig, refreshProviderConfig, getProviderConfig,
  saveProviderConfig, removeProviderKey, resetProviderConfig,
  getLastProviderModel, saveLastProviderModel,
} from './config.js';
import { ProviderError, providerErrorMessage } from '../core/provider-errors.js';
import { getRateLimitInfo } from './http.js';
import * as openaiCompatible from './openai-compatible.js';
import * as anthropic from './anthropic.js';
import * as gemini from './gemini.js';
import * as ollama from './ollama.js';

const ADAPTERS = {
  'openai-compatible': openaiCompatible,
  anthropic,
  gemini,
  ollama,
};

function requiresKeyFor(def, config) {
  if (def.requiresKey) return true;
  if (Array.isArray(def.presets)) {
    const preset = presetById(def.id, config.preset);
    if (preset?.requiresKey) return true;
  }
  return false;
}

function createProvider(def) {
  const adapter = ADAPTERS[def.kind];
  return {
    id: def.id,
    label: def.label,
    kind: def.kind,
    local: def.local,
    requiresKey: def.requiresKey,
    preferredModel: def.preferredModel || '',
    defaults: def.defaults || {},
    capabilities: def.capabilities || { tools: true, streaming: false },
    presets: def.presets || [],
    get config() { return getProviderConfig(def.id); },
    get baseUrl() { return getProviderConfig(def.id).baseUrl; },
    get configured() {
      const config = getProviderConfig(def.id);
      return !requiresKeyFor(def, config) || Boolean(config.apiKey);
    },
    get activePreset() {
      return presetById(def.id, getProviderConfig(def.id).preset);
    },
    async listModelInfos() {
      const config = getProviderConfig(def.id);
      if (config.baseUrlError) return { ok: false, error: config.baseUrlError, code: 'PROVIDER_INVALID_URL' };
      if (requiresKeyFor(def, config) && !config.apiKey) {
        return { ok: false, error: `${def.label}: configure a API key em Provedores`, code: 'PROVIDER_NOT_CONFIGURED' };
      }
      try {
        const infos = typeof adapter.listModelInfos === 'function'
          ? await adapter.listModelInfos(config, def)
          : (await adapter.listModels(config, def)).map((id) => ({ id }));
        return { ok: true, models: infos };
      } catch (e) {
        return { ok: false, error: providerErrorMessage(e), code: e?.code || 'PROVIDER_ERROR' };
      }
    },
    async listModels() {
      const res = await this.listModelInfos();
      if (!res.ok) return res;
      return { ok: true, models: res.models.map((m) => m.id) };
    },
    getRateLimitInfo() {
      return getRateLimitInfo(def.label);
    },
    async chat(messages, model, options = {}) {
      const config = getProviderConfig(def.id);
      if (config.baseUrlError) throw new ProviderError('PROVIDER_INVALID_URL', config.baseUrlError);
      if (requiresKeyFor(def, config) && !config.apiKey) {
        throw new ProviderError('PROVIDER_NOT_CONFIGURED', `${def.label}: configure a API key em Provedores`);
      }
      return adapter.chat(config, def, messages, model, options);
    },
  };
}

export const PROVIDERS = Object.fromEntries(PROVIDER_DEFINITIONS.map((def) => [def.id, createProvider(def)]));

export function getProvider(id) {
  return PROVIDERS[id] || PROVIDERS.basalt;
}

export function listProviders() {
  return Object.values(PROVIDERS);
}

export async function initProviders() {
  return initProviderConfig();
}

export async function refreshProviders() {
  return refreshProviderConfig();
}

export {
  PROVIDER_DEFINITIONS, getProviderDefinition, presetById,
  getProviderConfig, saveProviderConfig, removeProviderKey, resetProviderConfig,
  getLastProviderModel, saveLastProviderModel,
};
