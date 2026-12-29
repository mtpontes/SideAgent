// Provider Ollama (API nativa local) como adapter no contrato de providers.
// ponytail: sem SDK — fetch direto, o minimo necessario.
import { TOOLS } from '../core/tools.js';
import { classifyProviderHttpError } from '../core/provider-errors.js';

const OLLAMA_HOST = 'http://localhost:11434';

export const ollama = {
  id: 'ollama',
  label: 'Ollama',
  // ponytail: modelo preferencial quando instalado — senao, o primeiro da lista
  preferredModel: 'llama3.1',

  async listModels() {
    try {
      const res = await fetch(`${OLLAMA_HOST}/api/tags`, { signal: AbortSignal.timeout(3000) });
      if (!res.ok) return { ok: false, error: `Status ${res.status}` };
      const data = await res.json();
      const models = data.models?.map(m => m.name) || [];
      return { ok: true, models };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  },

  async chat(messages, model, options = {}) {
    const tools = options.tools ?? TOOLS;
    const payload = { model, messages, stream: false };
    if (Array.isArray(tools) && tools.length) payload.tools = tools;
    if (options.maxTokens) payload.options = { num_predict: options.maxTokens };
    const res = await fetch(`${OLLAMA_HOST}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const text = await res.text();
      throw classifyProviderHttpError(res.status, text, 'Ollama');
    }

    const data = await res.json();
    return data.message;
  },
};
