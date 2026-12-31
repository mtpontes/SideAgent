// Adapter Anthropic Messages API (usado por Anthropic oficial e Basalt local).
import { TOOLS } from '../core/tools.js';
import { extractContextWindowFromModelObject } from '../core/model-context.js';
import { toAnthropicTools, toAnthropicMessages, fromAnthropicResponse } from '../core/anthropic.js';
import { providerFetchJson, joinUrl } from './http.js';

function anthropicHeaders(config) {
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'anthropic-version': '2023-06-01',
    ...(config.headers || {}),
  };
  if (config.apiKey) headers['x-api-key'] = config.apiKey;
  return headers;
}

export async function listModelInfos(config, def) {
  const url = joinUrl(config.baseUrl, '/v1/models');
  const data = await providerFetchJson({
    url, method: 'GET', headers: anthropicHeaders(config), timeoutMs: Math.min(config.timeoutMs || 30000, 8000),
    label: def.label, secrets: [config.apiKey],
  });
  const out = [];
  for (const m of Array.isArray(data?.data) ? data.data : []) {
    const id = m?.id;
    if (typeof id !== 'string' || !id) continue;
    const contextWindow = extractContextWindowFromModelObject(m);
    out.push({ id, ...(contextWindow ? { contextWindow } : {}) });
  }
  return out;
}

export async function listModels(config, def) {
  return (await listModelInfos(config, def)).map((m) => m.id);
}

export async function chat(config, def, messages, model, options = {}) {
  const { system, messages: converted } = toAnthropicMessages(messages);
  const tools = options.tools ?? TOOLS;
  const body = {
    model,
    messages: converted,
    system,
    max_tokens: options.maxTokens ?? 4096,
  };
  if (Array.isArray(tools) && tools.length) body.tools = toAnthropicTools(tools);
  const url = joinUrl(config.baseUrl, '/v1/messages');
  const data = await providerFetchJson({
    url, method: 'POST', headers: anthropicHeaders(config), body, timeoutMs: config.timeoutMs,
    label: def.label, secrets: [config.apiKey], rateLimit: config.rateLimit,
  });
  return fromAnthropicResponse(data);
}
