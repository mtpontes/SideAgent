// Provider Ollama (API nativa local) como adapter no contrato de providers.
// ponytail: sem SDK — fetch direto, o minimo necessario.
import { TOOLS } from '../core/tools.js';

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

  async chat(messages, model) {
    const res = await fetch(`${OLLAMA_HOST}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages,
        tools: TOOLS,
        stream: false,
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Ollama error ${res.status}: ${text}`);
    }

    const data = await res.json();
    return data.message;
  },
};
