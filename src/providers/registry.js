// Catalogo de providers: metadados, defaults e presets. Ordem = dropdown (local-first).
export const OPENAI_COMPATIBLE_PRESETS = [
  { id: 'custom', label: 'Custom (baseURL livre)', baseUrl: 'http://localhost:1234/v1', requiresKey: false, local: true },
  { id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', requiresKey: true, local: false },
  { id: 'groq', label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', requiresKey: true, local: false },
  { id: 'together', label: 'Together', baseUrl: 'https://api.together.xyz/v1', requiresKey: true, local: false },
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', requiresKey: true, local: false },
  { id: 'mistral', label: 'Mistral', baseUrl: 'https://api.mistral.ai/v1', requiresKey: true, local: false },
  { id: 'xai', label: 'xAI', baseUrl: 'https://api.x.ai/v1', requiresKey: true, local: false },
];

export const PROVIDER_DEFINITIONS = [
  {
    id: 'basalt', label: 'Basalt', kind: 'anthropic', local: true, requiresKey: false,
    defaults: { baseUrl: 'http://127.0.0.1:8090', apiKey: 'basalt', headers: { 'anthropic-version': '2023-06-01' }, timeoutMs: 30000 },
    capabilities: { tools: true, streaming: false },
  },
  {
    id: 'ollama', label: 'Ollama', kind: 'ollama', local: true, requiresKey: false,
    preferredModel: 'llama3.1',
    defaults: { baseUrl: 'http://localhost:11434', timeoutMs: 30000 },
    capabilities: { tools: true, streaming: false },
  },
  {
    id: 'lmstudio', label: 'LM Studio', kind: 'openai-compatible', local: true, requiresKey: false,
    defaults: { baseUrl: 'http://localhost:1234/v1', timeoutMs: 30000 },
    capabilities: { tools: true, streaming: false },
  },
  {
    id: 'vllm', label: 'vLLM', kind: 'openai-compatible', local: true, requiresKey: false,
    defaults: { baseUrl: 'http://localhost:8000/v1', timeoutMs: 30000 },
    capabilities: { tools: true, streaming: false },
  },
  {
    id: 'llamacpp', label: 'llama.cpp server', kind: 'openai-compatible', local: true, requiresKey: false,
    defaults: { baseUrl: 'http://localhost:8080/v1', timeoutMs: 30000 },
    capabilities: { tools: true, streaming: false },
  },
  {
    id: 'localai', label: 'LocalAI', kind: 'openai-compatible', local: true, requiresKey: false,
    defaults: { baseUrl: 'http://localhost:8080/v1', timeoutMs: 30000 },
    capabilities: { tools: true, streaming: false },
  },
  {
    id: 'jan', label: 'Jan', kind: 'openai-compatible', local: true, requiresKey: false,
    defaults: { baseUrl: 'http://localhost:1337/v1', timeoutMs: 30000 },
    capabilities: { tools: true, streaming: false },
  },
  {
    id: 'textgen', label: 'text-generation-webui', kind: 'openai-compatible', local: true, requiresKey: false,
    defaults: { baseUrl: 'http://localhost:5000/v1', timeoutMs: 30000 },
    capabilities: { tools: true, streaming: false },
  },
  {
    id: 'koboldcpp', label: 'KoboldCpp', kind: 'openai-compatible', local: true, requiresKey: false,
    defaults: { baseUrl: 'http://localhost:5001/v1', timeoutMs: 30000 },
    capabilities: { tools: true, streaming: false },
  },
  {
    id: 'openai-compatible', label: 'OpenAI-compatible', kind: 'openai-compatible', local: false, requiresKey: false,
    presets: OPENAI_COMPATIBLE_PRESETS,
    defaults: { baseUrl: 'http://localhost:1234/v1', preset: 'custom', timeoutMs: 30000 },
    capabilities: { tools: true, streaming: false },
  },
  {
    id: 'openai', label: 'OpenAI', kind: 'openai-compatible', local: false, requiresKey: true,
    defaults: { baseUrl: 'https://api.openai.com/v1', defaultModel: 'gpt-4o-mini', timeoutMs: 30000 },
    capabilities: { tools: true, streaming: false },
  },
  {
    id: 'anthropic', label: 'Anthropic', kind: 'anthropic', local: false, requiresKey: true,
    defaults: { baseUrl: 'https://api.anthropic.com', headers: { 'anthropic-version': '2023-06-01' }, timeoutMs: 30000 },
    capabilities: { tools: true, streaming: false },
  },
  {
    id: 'gemini', label: 'Gemini', kind: 'gemini', local: false, requiresKey: true,
    defaults: { baseUrl: 'https://generativelanguage.googleapis.com', defaultModel: 'gemini-2.5-flash', timeoutMs: 30000 },
    capabilities: { tools: true, streaming: false },
  },
];

export const PROVIDER_BY_ID = Object.fromEntries(PROVIDER_DEFINITIONS.map((d) => [d.id, d]));

export function getProviderDefinition(id) {
  return PROVIDER_BY_ID[id] || PROVIDER_BY_ID.basalt;
}

export function presetById(id, presetId) {
  const def = getProviderDefinition(id);
  return (def.presets || []).find((p) => p.id === presetId) || null;
}
