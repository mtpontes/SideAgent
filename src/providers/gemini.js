// Adapter Google Gemini (Generative Language API).
import { TOOLS } from '../core/tools.js';
import { buildGeminiBody, fromGeminiResponse } from '../core/gemini.js';
import { extractContextWindowFromModelObject } from '../core/model-context.js';
import { ProviderError } from '../core/provider-errors.js';
import { providerFetchJson, providerHeaders } from './http.js';

function geminiBase(config) {
  return String(config.baseUrl || '').replace(/\/v1beta\/?$/, '').replace(/\/+$/, '');
}

function geminiHeaders(config) {
  const headers = providerHeaders(config, { Accept: 'application/json' });
  if (config.apiKey) headers['x-goog-api-key'] = config.apiKey;
  return headers;
}

export async function listModelInfos(config, def) {
  const url = `${geminiBase(config)}/v1beta/models`;
  const data = await providerFetchJson({
    url, method: 'GET', headers: geminiHeaders(config), timeoutMs: Math.min(config.timeoutMs || 30000, 8000),
    label: def.label, secrets: [config.apiKey],
  });
  const out = [];
  for (const m of Array.isArray(data?.models) ? data.models : []) {
    if (Array.isArray(m?.supportedGenerationMethods) && !m.supportedGenerationMethods.includes('generateContent')) continue;
    const id = String(m?.name || '').replace(/^models\//, '');
    if (!id) continue;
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
  const body = buildGeminiBody(messages, tools, { maxTokens: options.maxTokens });
  const url = `${geminiBase(config)}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const data = await providerFetchJson({
    url, method: 'POST', headers: { ...geminiHeaders(config), 'Content-Type': 'application/json' }, body,
    timeoutMs: config.timeoutMs, label: def.label, secrets: [config.apiKey], rateLimit: config.rateLimit,
  });
  if (!data?.candidates?.length && data?.promptFeedback?.blockReason) {
    throw new ProviderError('GEMINI_BLOCKED', `Gemini bloqueou a resposta: ${data.promptFeedback.blockReason}`);
  }
  return fromGeminiResponse(data);
}
