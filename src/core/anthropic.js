// Conversao pura entre o formato interno (estilo OpenAI) e a API Anthropic usada pelo Basalt.
// ponytail: sem SDK, sem cache/streaming — apenas o mapeamento minimo.
import { normalizeUsage } from './token-pricing.js';

export function toAnthropicTools(tools) {
  return tools.map(t => ({
    name: t.function.name,
    description: t.function.description,
    input_schema: t.function.parameters,
  }));
}

export function toAnthropicMessages(messages) {
  const result = [];
  let systemText = '';

  for (const msg of messages) {
    if (msg.role === 'system') {
      systemText += (systemText ? '\n' : '') + msg.content;
      continue;
    }

    if (msg.role === 'user') {
      result.push({ role: 'user', content: msg.content });
      continue;
    }

    if (msg.role === 'assistant') {
      // ponytail: content + tool_calls juntos (OpenAI style)
      const blocks = [];
      // Fase 13.3: preserva thinking na ida e volta (display/transiente)
      if (msg.thinking) blocks.push({ type: 'thinking', thinking: msg.thinking });
      if (msg.content) blocks.push({ type: 'text', text: msg.content });
      if (msg.tool_calls) {
        for (const tc of msg.tool_calls) {
          blocks.push({
            type: 'tool_use',
            id: tc.id,
            name: tc.function.name,
            input: typeof tc.function.arguments === 'string'
              ? JSON.parse(tc.function.arguments)
              : (tc.function.arguments || {}),
          });
        }
      }
      result.push({ role: 'assistant', content: blocks });
      continue;
    }

    if (msg.role === 'tool') {
      // ponytail: agrupa tool_results consecutivos numa unica mensagem user
      // (API Anthropic exige todos os tool_results de um turno assistant juntos)
      const lastMsg = result[result.length - 1];
      if (lastMsg && lastMsg.role === 'user' && Array.isArray(lastMsg.content) && lastMsg.content[0]?.type === 'tool_result') {
        lastMsg.content.push({
          type: 'tool_result',
          tool_use_id: msg.tool_call_id,
          content: msg.content,
        });
      } else {
        result.push({
          role: 'user',
          content: [{
            type: 'tool_result',
            tool_use_id: msg.tool_call_id,
            content: msg.content,
          }],
        });
      }
      continue;
    }
  }

  return { system: systemText, messages: result };
}

export function fromAnthropicResponse(data) {
  const msg = { role: 'assistant', content: '' };

  for (const block of data.content || []) {
    if (block.type === 'text') {
      msg.content += block.text;
    } else if (block.type === 'tool_use') {
      if (!msg.tool_calls) msg.tool_calls = [];
      msg.tool_calls.push({
        id: block.id,
        type: 'function',
        function: {
          name: block.name,
          arguments: JSON.stringify(block.input),
        },
      });
    } else if (block.type === 'thinking' && block.thinking) {
      // Fase 13.3: preserva thinking para a trilha de atividade
      msg.thinking = (msg.thinking ? `${msg.thinking}\n` : '') + block.thinking;
    }
    // ponytail: demais tipos de bloco sao ignorados
  }
  const usage = normalizeUsage(data?.usage);
  if (usage) msg.usage = usage;

  return msg;
}
