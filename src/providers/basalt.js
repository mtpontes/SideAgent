// Provider Basalt (API estilo Anthropic local) como adapter no contrato de providers.
// ponytail: conversao em core/anthropic.js, sem cache/streaming.
import { TOOLS } from '../core/tools.js';
import { toAnthropicTools, toAnthropicMessages, fromAnthropicResponse } from '../core/anthropic.js';

const BASALT_HOST = 'http://127.0.0.1:8090';
const BASALT_TOKEN = 'basalt';

export const basalt = {
  id: 'basalt',
  label: 'Basalt',

  async listModels() {
    try {
      const res = await fetch(`${BASALT_HOST}/v1/models`, {
        signal: AbortSignal.timeout(3000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const models = (data.data || []).map(m => m.id);
      return { ok: true, models };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  },

  async chat(messages, model) {
    const { system, messages: converted } = toAnthropicMessages(messages);

    const body = {
      model,
      messages: converted,
      tools: toAnthropicTools(TOOLS),
      system,
      max_tokens: 4096,
    };

    const res = await fetch(`${BASALT_HOST}/v1/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': BASALT_TOKEN,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Basalt error ${res.status}: ${text}`);
    }

    const data = await res.json();
    return fromAnthropicResponse(data);
  },
};
