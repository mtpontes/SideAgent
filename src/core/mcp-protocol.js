// Protocolo MCP puro: JSON-RPC, SSE, nomes de tools, schemas, politicas e conteudo.
export const MCP_PROTOCOL_VERSION = '2025-06-18';
export const MCP_CLIENT_INFO = { name: 'SideAgent', version: '0.1.0' };

export function rpcRequest(id, method, params = {}) {
  return { jsonrpc: '2.0', id, method, params };
}

export function rpcNotification(method, params = {}) {
  return { jsonrpc: '2.0', method, params };
}

export function rpcResponse(id, result) {
  return { jsonrpc: '2.0', id, result };
}

export function rpcError(id, code, message, data) {
  const error = { code, message };
  if (data !== undefined) error.data = data;
  return { jsonrpc: '2.0', id, error };
}

export function parseJsonRpcLine(line) {
  const text = String(line || '').trim();
  if (!text) return null;
  try {
    const msg = JSON.parse(text);
    if (!msg || msg.jsonrpc !== '2.0') return null;
    return msg;
  } catch {
    return null;
  }
}

export function parseSseText(text) {
  const out = [];
  const events = String(text || '').replace(/\r\n?/g, '\n').split('\n\n');
  for (const block of events) {
    const dataLines = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
    }
    if (!dataLines.length) continue;
    const raw = dataLines.join('\n').trim();
    if (!raw || raw === '[DONE]') continue;
    try {
      const msg = JSON.parse(raw);
      if (msg && msg.jsonrpc === '2.0') out.push(msg);
    } catch { /* ignora evento malformado */ }
  }
  return out;
}

export function createSseParser(onMessage) {
  let buffer = '';
  return (chunk) => {
    buffer += chunk;
    const events = buffer.replace(/\r\n?/g, '\n').split('\n\n');
    buffer = events.pop() || '';
    for (const block of events) {
      const dataLines = [];
      for (const line of block.split('\n')) {
        if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
      }
      if (!dataLines.length) continue;
      const raw = dataLines.join('\n').trim();
      if (!raw || raw === '[DONE]') continue;
      try {
        const msg = JSON.parse(raw);
        if (msg && msg.jsonrpc === '2.0') onMessage(msg);
      } catch { /* ignore */ }
    }
  };
}

function slugPart(value) {
  return String(value || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase() || 'x';
}

export function mcpToolName(serverName, toolName) {
  const raw = `mcp__${slugPart(serverName)}__${slugPart(toolName)}`;
  if (raw.length <= 64) return raw;
  return raw.slice(0, 64);
}

export function isMcpToolName(name) {
  return String(name || '').startsWith('mcp__');
}

export function normalizeJsonSchema(schema) {
  const src = schema && typeof schema === 'object' && !Array.isArray(schema) ? schema : {};
  const out = { type: 'object', properties: {}, required: [] };
  if (src.type === 'object') out.type = 'object';
  if (src.properties && typeof src.properties === 'object' && !Array.isArray(src.properties)) {
    let count = 0;
    for (const [key, value] of Object.entries(src.properties)) {
      if (count >= 100) break;
      if (!value || typeof value !== 'object') continue;
      out.properties[key] = sanitizeSchemaNode(value, 0);
      count++;
    }
  }
  if (Array.isArray(src.required)) out.required = src.required.filter((r) => typeof r === 'string').slice(0, 100);
  if (typeof src.description === 'string') out.description = src.description.slice(0, 1000);
  return out;
}

function sanitizeSchemaNode(node, depth) {
  if (depth > 6) return { type: typeof node?.type === 'string' ? node.type : 'object' };
  const out = {};
  const allowed = ['type', 'description', 'enum', 'items', 'properties', 'required', 'minimum', 'maximum', 'default', 'additionalProperties'];
  for (const key of allowed) {
    if (!(key in node)) continue;
    const val = node[key];
    if (key === 'properties' && val && typeof val === 'object') {
      out.properties = {};
      for (const [k, v] of Object.entries(val).slice(0, 100)) {
        if (v && typeof v === 'object') out.properties[k] = sanitizeSchemaNode(v, depth + 1);
      }
    } else if (key === 'items' && val && typeof val === 'object') {
      out.items = sanitizeSchemaNode(val, depth + 1);
    } else if (key === 'required' && Array.isArray(val)) {
      out.required = val.filter((v) => typeof v === 'string').slice(0, 100);
    } else if (key === 'enum' && Array.isArray(val)) {
      out.enum = val.slice(0, 100);
    } else if (key === 'description' && typeof val === 'string') {
      out.description = val.slice(0, 1000);
    } else if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean' || val === null) {
      out[key] = val;
    }
  }
  if (!out.type && out.properties) out.type = 'object';
  return out;
}

export function normalizeMcpTools(server, rawTools) {
  const tools = Array.isArray(rawTools) ? rawTools : [];
  return tools.slice(0, 200).map((tool) => {
    const name = String(tool?.name || '').trim();
    const serverName = String(server?.name || server?.id || 'server');
    return {
      name,
      agentName: mcpToolName(serverName, name),
      description: String(tool?.description || '').slice(0, 1000),
      inputSchema: normalizeJsonSchema(tool?.inputSchema),
      annotations: {
        readOnlyHint: tool?.annotations?.readOnlyHint === true,
        destructiveHint: tool?.annotations?.destructiveHint === true,
        idempotentHint: tool?.annotations?.idempotentHint === true,
      },
    };
  }).filter((t) => t.name && t.agentName);
}

export function toAgentMcpTools(server, tools) {
  return (tools || []).map((tool) => ({
    type: 'function',
    function: {
      name: tool.agentName,
      description: `[MCP ${server.name}] ${tool.description || 'Ferramenta externa MCP (dados de terceiros)'}`.slice(0, 1200),
      parameters: tool.inputSchema,
    },
  }));
}

export function normalizeMcpResources(server, rawResources) {
  return (Array.isArray(rawResources) ? rawResources : []).slice(0, 200).map((r) => ({
    uri: String(r?.uri || ''),
    name: String(r?.name || r?.uri || '').slice(0, 200),
    description: String(r?.description || '').slice(0, 1000),
    mimeType: String(r?.mimeType || '').slice(0, 120),
    serverName: server?.name || '',
  })).filter((r) => r.uri);
}

export function normalizeMcpPrompts(server, rawPrompts) {
  return (Array.isArray(rawPrompts) ? rawPrompts : []).slice(0, 200).map((p) => ({
    name: String(p?.name || ''),
    description: String(p?.description || '').slice(0, 1000),
    arguments: (Array.isArray(p?.arguments) ? p.arguments : []).slice(0, 50).map((a) => ({
      name: String(a?.name || ''),
      description: String(a?.description || '').slice(0, 500),
      required: a?.required === true,
    })).filter((a) => a.name),
    serverName: server?.name || '',
  })).filter((p) => p.name);
}

export function mcpContentToText(result, maxChars = 12000) {
  const content = Array.isArray(result?.content) ? result.content : [];
  const parts = [];
  for (const item of content) {
    if (item?.type === 'text' && typeof item.text === 'string') parts.push(item.text);
    else if (item?.type === 'image') parts.push(`[imagem MCP ${item.mimeType || ''} omitida]`);
    else if (item?.type === 'resource' && item.resource?.text) parts.push(String(item.resource.text));
    else if (item?.type === 'resource_link') parts.push(`[resource ${item.uri || ''}]`);
  }
  let text = parts.join('\n');
  if (result?.structuredContent !== undefined) {
    try { text = text || JSON.stringify(result.structuredContent); } catch { /* ignore */ }
  }
  if (text.length > maxChars) text = `${text.slice(0, maxChars)}\n... [truncado]`;
  return text;
}

export function mcpPolicyDecision(toolInfo, policies = {}) {
  const key = toolInfo?.toolName || toolInfo?.name || toolInfo?.agentName;
  const configured = policies?.[key] || 'ask';
  let decision = ['ask', 'allow', 'deny'].includes(configured) ? configured : 'ask';
  if (toolInfo?.annotations?.destructiveHint === true && decision === 'allow') decision = 'ask';
  return decision;
}

export function redactSecrets(text, secrets = []) {
  let s = String(text ?? '');
  for (const secret of secrets) {
    if (!secret || String(secret).length < 3) continue;
    s = s.split(String(secret)).join('***');
  }
  s = s.replace(/(authorization|x-api-key|api-key)\s*[:=]\s*[^\n]+/gi, '$1: ***');
  s = s.replace(/token\s*[:=]\s*[^\s",}]+/gi, 'token: ***');
  return s;
}

export function validateHttpUrl(raw) {
  let url;
  try { url = new URL(String(raw || '')); } catch { return { ok: false, error: 'URL invalida' }; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, error: 'URL deve usar http(s)' };
  if (url.username || url.password) return { ok: false, error: 'URL nao pode conter credenciais' };
  return { ok: true, url: url.toString() };
}

export function normalizeHeaders(headers) {
  const out = {};
  if (!headers || typeof headers !== 'object') return out;
  let count = 0;
  for (const [k, v] of Object.entries(headers)) {
    if (count >= 30) break;
    const key = String(k || '').trim();
    if (!key) continue;
    out[key] = String(v ?? '');
    count++;
  }
  return out;
}

export function normalizeStringMap(map) {
  const out = {};
  if (!map || typeof map !== 'object') return out;
  for (const [k, v] of Object.entries(map)) {
    const key = String(k || '').trim();
    if (!key) continue;
    out[key] = String(v ?? '');
  }
  return out;
}

export function normalizeServerPolicy(policies) {
  const out = {};
  if (!policies || typeof policies !== 'object') return out;
  for (const [k, v] of Object.entries(policies)) {
    if (['ask', 'allow', 'deny'].includes(v)) out[String(k)] = v;
  }
  return out;
}

export function mcpToolDisplayName(name) {
  return String(name || '').replace(/^mcp__/, '').replace(/__/g, ' / ');
}
