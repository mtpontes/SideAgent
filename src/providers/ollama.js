// Provider Ollama (API nativa local) como adapter no contrato de providers.
import { TOOLS } from '../core/tools.js';
import { normalizeUsage } from '../core/token-pricing.js';
import { providerFetchJson, providerHeaders, joinUrl } from './http.js';

export async function listModelInfos(config, def) {
  const url = joinUrl(config.baseUrl, '/api/tags');
  const headers = providerHeaders(config, { Accept: 'application/json' });
  const data = await providerFetchJson({
    url, method: 'GET', headers,
    timeoutMs: Math.min(config.timeoutMs || 30000, 4000), label: def.label, secrets: [config.apiKey],
  });
  const loaded = new Map();
  try {
    const psUrl = joinUrl(config.baseUrl, '/api/ps');
    const ps = await providerFetchJson({
      url: psUrl, method: 'GET', headers,
      timeoutMs: Math.min(config.timeoutMs || 30000, 2000), label: def.label, secrets: [config.apiKey],
    });
    for (const item of Array.isArray(ps?.models) ? ps.models : []) {
      const name = item?.name || item?.model;
      const ctx = Number(item?.context_length);
      if (typeof name === 'string' && Number.isFinite(ctx) && ctx >= 512) {
        loaded.set(name, Math.trunc(ctx));
      }
    }
  } catch { /* /api/ps e opcional */ }
  const out = [];
  for (const m of Array.isArray(data?.models) ? data.models : []) {
    const name = m?.name;
    if (typeof name !== 'string' || !name) continue;
    const contextWindow = loaded.get(name) || loaded.get(String(name).replace(/:latest$/, ''));
    out.push({ id: name, ...(contextWindow ? { contextWindow } : {}) });
  }
  return out;
}

export async function listModels(config, def) {
  return (await listModelInfos(config, def)).map((m) => m.id);
}

export async function chat(config, def, messages, model, options = {}) {
  const tools = options.tools ?? TOOLS;
  // Fase 13.3: thinking e transiente de display; nao vai no body do provider
  const payload = { model, messages: messages.map(({ thinking, ...rest }) => rest), stream: false };
  if (Array.isArray(tools) && tools.length) payload.tools = tools;
  if (options.maxTokens) payload.options = { num_predict: options.maxTokens };
  const url = joinUrl(config.baseUrl, '/api/chat');
  const data = await providerFetchJson({
    url, method: 'POST', headers: providerHeaders(config, { 'Content-Type': 'application/json' }), body: payload,
    timeoutMs: config.timeoutMs, label: def.label, secrets: [config.apiKey], rateLimit: config.rateLimit,
  });
  if (!data?.message) throw new Error(`${def.label} retornou resposta sem message`);
  const msg = data.message;
  const usage = normalizeUsage(data);
  return {
    role: 'assistant',
    content: typeof msg.content === 'string' ? msg.content : '',
    ...(Array.isArray(msg.tool_calls) && msg.tool_calls.length ? { tool_calls: msg.tool_calls } : {}),
    ...(usage ? { usage } : {}),
  };
}
