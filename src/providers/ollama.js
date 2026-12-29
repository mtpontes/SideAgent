// Provider Ollama (API nativa local) como adapter no contrato de providers.
import { TOOLS } from '../core/tools.js';
import { providerFetchJson, providerHeaders, joinUrl } from './http.js';

export async function listModels(config, def) {
  const url = joinUrl(config.baseUrl, '/api/tags');
  const data = await providerFetchJson({
    url, method: 'GET', headers: providerHeaders(config, { Accept: 'application/json' }),
    timeoutMs: Math.min(config.timeoutMs || 30000, 4000), label: def.label, secrets: [config.apiKey],
  });
  return (data?.models || []).map((m) => m.name).filter((name) => typeof name === 'string' && name);
}

export async function chat(config, def, messages, model, options = {}) {
  const tools = options.tools ?? TOOLS;
  const payload = { model, messages, stream: false };
  if (Array.isArray(tools) && tools.length) payload.tools = tools;
  if (options.maxTokens) payload.options = { num_predict: options.maxTokens };
  const url = joinUrl(config.baseUrl, '/api/chat');
  const data = await providerFetchJson({
    url, method: 'POST', headers: providerHeaders(config, { 'Content-Type': 'application/json' }), body: payload,
    timeoutMs: config.timeoutMs, label: def.label, secrets: [config.apiKey],
  });
  if (!data?.message) throw new Error(`${def.label} retornou resposta sem message`);
  const msg = data.message;
  return {
    role: 'assistant',
    content: typeof msg.content === 'string' ? msg.content : '',
    ...(Array.isArray(msg.tool_calls) && msg.tool_calls.length ? { tool_calls: msg.tool_calls } : {}),
  };
}
