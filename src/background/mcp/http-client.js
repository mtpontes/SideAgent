// Cliente MCP Streamable HTTP/SSE: JSON-RPC via POST, respostas JSON ou SSE.
import {
  MCP_PROTOCOL_VERSION, MCP_CLIENT_INFO, rpcRequest, rpcNotification, parseSseText,
  validateHttpUrl, normalizeHeaders,
} from '../../core/mcp-protocol.js';

export class McpTransportError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'McpTransportError';
    this.code = code;
    this.status = details.status ?? null;
    this.data = details.data ?? null;
  }
}

function timeoutSignal(ms) {
  if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) return AbortSignal.timeout(ms);
  const ctrl = new AbortController();
  setTimeout(() => ctrl.abort(), ms);
  return ctrl.signal;
}

export class McpHttpTransport {
  constructor(server, { fetchImpl } = {}) {
    this.server = server;
    this.fetchImpl = fetchImpl || ((...args) => fetch(...args));
    this.sessionId = null;
    this.protocolVersion = MCP_PROTOCOL_VERSION;
    this.nextId = 1;
    this.initialized = false;
  }

  baseHeaders() {
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...normalizeHeaders(this.server.headers),
    };
    if (this.sessionId) headers['Mcp-Session-Id'] = this.sessionId;
    return headers;
  }

  async post(payload, { timeoutMs, notification = false } = {}) {
    const checked = validateHttpUrl(this.server.url);
    if (!checked.ok) throw new McpTransportError('MCP_INVALID_URL', checked.error);
    const ms = timeoutMs || Number(this.server.timeoutMs) || 30000;
    let res;
    try {
      res = await this.fetchImpl(checked.url, {
        method: 'POST',
        headers: this.baseHeaders(),
        body: JSON.stringify(payload),
        signal: timeoutSignal(ms),
      });
    } catch (e) {
      const msg = String(e?.message || e);
      if (/abort|timeout/i.test(msg)) throw new McpTransportError('MCP_TIMEOUT', `Servidor MCP nao respondeu em ${ms}ms`);
      throw new McpTransportError('MCP_SERVER_OFFLINE', `Falha de rede ao conectar no servidor MCP: ${msg}`);
    }
    const sid = res.headers?.get?.('mcp-session-id');
    if (sid) this.sessionId = sid;
    if (res.status === 401 || res.status === 403) {
      throw new McpTransportError('MCP_AUTH_ERROR', `Servidor MCP recusou autenticacao (HTTP ${res.status})`, { status: res.status });
    }
    if (notification) {
      if (!res.ok) throw new McpTransportError('MCP_HTTP_ERROR', `Servidor MCP retornou HTTP ${res.status}`, { status: res.status });
      return null;
    }
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new McpTransportError('MCP_HTTP_ERROR', `Servidor MCP retornou HTTP ${res.status}: ${body.slice(0, 300)}`, { status: res.status });
    }
    if (res.status === 202 || res.status === 204) return null;
    const ct = String(res.headers?.get?.('content-type') || '').toLowerCase();
    let messages = [];
    if (ct.includes('text/event-stream')) {
      const text = await res.text();
      messages = parseSseText(text);
    } else {
      const text = await res.text();
      if (text.trim()) {
        try {
          const parsed = JSON.parse(text);
          messages = Array.isArray(parsed) ? parsed : [parsed];
        } catch {
          throw new McpTransportError('MCP_INVALID_RESPONSE', 'Resposta JSON invalida do servidor MCP');
        }
      }
    }
    if (!messages.length) throw new McpTransportError('MCP_INVALID_RESPONSE', 'Servidor MCP nao retornou resposta JSON-RPC');
    if (payload.id != null) {
      const msg = messages.find((m) => m.id === payload.id) || messages[messages.length - 1];
      if (msg?.error) {
        throw new McpTransportError('MCP_TOOL_ERROR', `Servidor MCP retornou erro: ${msg.error.message || JSON.stringify(msg.error)}`, { data: msg.error });
      }
      return msg?.result ?? null;
    }
    return messages;
  }

  async request(method, params = {}, { timeoutMs } = {}) {
    const id = this.nextId++;
    return this.post(rpcRequest(id, method, params), { timeoutMs });
  }

  async notify(method, params = {}) {
    return this.post(rpcNotification(method, params), { notification: true });
  }

  async initialize() {
    const result = await this.request('initialize', {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: MCP_CLIENT_INFO,
    });
    if (result?.protocolVersion) this.protocolVersion = result.protocolVersion;
    await this.notify('notifications/initialized', {});
    this.initialized = true;
    return result;
  }

  async listTools() {
    const res = await this.request('tools/list', {});
    return res?.tools || [];
  }

  async callTool(name, args = {}, { timeoutMs } = {}) {
    return this.request('tools/call', { name, arguments: args || {} }, { timeoutMs });
  }

  async listResources() {
    const res = await this.request('resources/list', {});
    return res?.resources || [];
  }

  async listResourceTemplates() {
    const res = await this.request('resources/templates/list', {});
    return res?.resourceTemplates || [];
  }

  async readResource(uri) {
    return this.request('resources/read', { uri });
  }

  async listPrompts() {
    const res = await this.request('prompts/list', {});
    return res?.prompts || [];
  }

  async getPrompt(name, args = {}) {
    return this.request('prompts/get', { name, arguments: args || {} });
  }

  async ping() {
    return this.request('ping', {});
  }
}
