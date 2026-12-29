// Operacoes puras sobre o historico de conversa (sem chrome.storage).
import { LIMITS } from '../shared/constants.js';

// Remove assistant com tool_calls e os tool results seguintes (e tool results orfaos).
// Um historico parcial salvo no meio do loop de tool calls quebraria o provider:
// tool_use sem tool_result correspondente e invalido.
export function sanitizeHistory(saved) {
  if (!Array.isArray(saved)) return [];
  const result = saved.slice();

  for (let i = 0; i < result.length; i++) {
    const m = result[i];
    if (m.role === 'assistant' && m.tool_calls?.length) {
      let j = i + 1;
      while (j < result.length && result[j].role === 'tool') j++;
      result.splice(i, j - i);
      i--;
      continue;
    }
    if (m.role === 'tool') {
      result.splice(i, 1);
      i--;
    }
  }

  return result;
}

export function trimHistory(messages) {
  return messages.slice(-LIMITS.MAX_SAVED_MESSAGES);
}
