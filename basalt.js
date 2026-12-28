// Basalt: provider Anthropic API local
// ponytail: conversao minima OpenAI->Anthropic, sem cache/streaming

const BASALT_HOST = 'http://127.0.0.1:8090';
const BASALT_TOKEN = 'basalt';

function anthropicTools(tools) {
  return tools.map(t => ({
    name: t.function.name,
    description: t.function.description,
    input_schema: t.function.parameters,
  }));
}

function toAnthropicMessages(messages) {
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
      // (API Anthropic exige todos os tool_results de um turnoassistant juntos)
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

async function callBasalt(messages, model) {
  const { system, messages: converted } = toAnthropicMessages(messages);

  const body = {
    model,
    messages: converted,
    tools: anthropicTools(TOOLS),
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

  // Converte resposta Anthropic -> OpenAI format pro sidebar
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
    }
    // ponytail: ignora thinking blocks
  }

  return { message: msg };
}

async function checkBasaltHealth() {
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
}