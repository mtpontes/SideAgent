// Adapter OpenAI-compatible: /models e /chat/completions (OpenAI, locais e genericos).
import { TOOLS } from '../core/tools.js';
import { extractContextWindowFromModelObject } from '../core/model-context.js';
import { ProviderError, classifyProviderHttpError, redactText } from '../core/provider-errors.js';
import { normalizeUsage } from '../core/token-pricing.js';
import { providerFetchJson, providerHeaders, joinUrl } from './http.js';

function extractMessage(data) {
  const msg = data?.choices?.[0]?.message;
  if (!msg) throw new ProviderError('PROVIDER_INVALID_RESPONSE', 'Resposta OpenAI-compatible sem choices[0].message');
  const out = { role: 'assistant', content: typeof msg.content === 'string' ? msg.content : (msg.content == null ? '' : JSON.stringify(msg.content)) };
  const usage = normalizeUsage(data?.usage);
  if (usage) out.usage = usage;
  if (Array.isArray(msg.tool_calls) && msg.tool_calls.length) {
    out.tool_calls = msg.tool_calls.map((tc) => ({
      id: tc.id || `call_${Math.random().toString(36).slice(2, 10)}`,
      type: 'function',
      function: {
        name: tc.function?.name || tc.name || '',
        arguments: typeof tc.function?.arguments === 'string'
          ? tc.function.arguments
          : JSON.stringify(tc.function?.arguments || tc.arguments || {}),
      },
    }));
  }
  return out;
}

export async function listModelInfos(config, def) {
  const url = joinUrl(config.baseUrl, '/models');
  const headers = providerHeaders(config, { Accept: 'application/json' });
  const data = await providerFetchJson({
    url, method: 'GET', headers, timeoutMs: Math.min(config.timeoutMs || 30000, 8000),
    label: def.label, secrets: [config.apiKey],
  });
  const list = Array.isArray(data?.data) ? data.data : (Array.isArray(data?.models) ? data.models : []);
  const out = [];
  for (const m of list) {
    const id = m?.id || m?.name;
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
  const tools = options.tools ?? TOOLS;
  // Fase 13.3: thinking e transiente de display; nao vai no body do provider
  const body = { model, messages: messages.map(({ thinking, ...rest }) => rest), stream: false };
  if (Array.isArray(tools) && tools.length) body.tools = tools;
  if (options.maxTokens) body.max_tokens = options.maxTokens;
  const url = joinUrl(config.baseUrl, '/chat/completions');
  const headers = providerHeaders(config, { 'Content-Type': 'application/json' });
  try {
    const data = await providerFetchJson({
      url, method: 'POST', headers, body, timeoutMs: config.timeoutMs,
      label: def.label, secrets: [config.apiKey], rateLimit: config.rateLimit,
    });
    return extractMessage(data);
  } catch (e) {
    if (e instanceof ProviderError) throw e;
    throw classifyProviderHttpError(500, redactText(String(e?.message || e), [config.apiKey]), def.label);
  }
}
