// Conversao pura entre o formato interno e a API Gemini (generateContent).
import { normalizeUsage } from './token-pricing.js';
function geminiSchema(schema) {
  const src = schema && typeof schema === 'object' ? schema : {};
  const out = {};
  const type = src.type === 'integer' ? 'number' : src.type;
  if (typeof type === 'string') out.type = type === 'number' ? 'NUMBER' : type === 'string' ? 'STRING' : type === 'boolean' ? 'BOOLEAN' : type === 'array' ? 'ARRAY' : type === 'object' ? 'OBJECT' : type;
  if (typeof src.description === 'string') out.description = src.description.slice(0, 1000);
  if (Array.isArray(src.enum)) out.enum = src.enum.slice(0, 100);
  if (src.items && typeof src.items === 'object') out.items = geminiSchema(src.items);
  if (src.properties && typeof src.properties === 'object') {
    out.properties = {};
    for (const [key, val] of Object.entries(src.properties).slice(0, 100)) {
      if (val && typeof val === 'object') out.properties[key] = geminiSchema(val);
    }
  }
  if (Array.isArray(src.required)) out.required = src.required.filter((r) => typeof r === 'string').slice(0, 100);
  if (!out.type) out.type = out.properties ? 'OBJECT' : 'STRING';
  return out;
}

function parseMaybeJson(text) {
  if (typeof text !== 'string') return text ?? {};
  try { return JSON.parse(text); } catch { return { content: text }; }
}

export function toGeminiContents(messages) {
  const contents = [];
  let systemText = '';
  const toolNames = new Map();
  const push = (role, part) => {
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts.push(part);
    else contents.push({ role, parts: [part] });
  };
  for (const msg of messages || []) {
    if (msg.role === 'system') {
      systemText += (systemText ? '\n' : '') + String(msg.content || '');
      continue;
    }
    if (msg.role === 'user') {
      push('user', { text: String(msg.content || '') });
      continue;
    }
    if (msg.role === 'assistant') {
      if (msg.content) push('model', { text: String(msg.content) });
      for (const tc of msg.tool_calls || []) {
        const name = tc?.function?.name;
        if (!name) continue;
        if (tc.id) toolNames.set(tc.id, name);
        const args = typeof tc.function.arguments === 'string'
          ? parseMaybeJson(tc.function.arguments)
          : (tc.function.arguments || {});
        push('model', { functionCall: { name, args } });
      }
      continue;
    }
    if (msg.role === 'tool') {
      const name = toolNames.get(msg.tool_call_id) || 'tool_result';
      push('user', { functionResponse: { name, response: parseMaybeJson(msg.content) } });
    }
  }
  return { contents, systemText };
}

export function buildGeminiBody(messages, tools = [], { maxTokens } = {}) {
  const { contents, systemText } = toGeminiContents(messages);
  const body = { contents };
  if (systemText) body.system_instruction = { parts: [{ text: systemText }] };
  if (Array.isArray(tools) && tools.length) {
    body.tools = [{
      functionDeclarations: tools.map((t) => ({
        name: t.function.name,
        description: t.function.description || '',
        parameters: geminiSchema(t.function.parameters),
      })),
    }];
  }
  if (maxTokens) body.generationConfig = { maxOutputTokens: maxTokens };
  return body;
}

export function fromGeminiResponse(data) {
  const candidate = data?.candidates?.[0];
  const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
  let content = '';
  const toolCalls = [];
  for (const part of parts) {
    if (typeof part.text === 'string') content += part.text;
    if (part.functionCall) {
      toolCalls.push({
        id: `gemini_call_${toolCalls.length}_${part.functionCall.name || 'tool'}`,
        type: 'function',
        function: {
          name: part.functionCall.name,
          arguments: JSON.stringify(part.functionCall.args || {}),
        },
      });
    }
  }
  const msg = { role: 'assistant', content };
  if (toolCalls.length) msg.tool_calls = toolCalls;
  const usage = normalizeUsage(data?.usageMetadata);
  if (usage) msg.usage = usage;
  return msg;
}
