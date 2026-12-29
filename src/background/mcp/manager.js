// Gerenciador MCP no background: configuracao, conexoes, discovery, tools/resources/prompts.
import { MSG } from '../../shared/constants.js';
import {
  MCP_PROTOCOL_VERSION, MCP_CLIENT_INFO, normalizeHeaders, normalizeStringMap,
  normalizeServerPolicy, validateHttpUrl, normalizeMcpTools, normalizeMcpResources,
  normalizeMcpPrompts, toAgentMcpTools, mcpToolName, mcpPolicyDecision, mcpContentToText,
  redactSecrets,
} from '../../core/mcp-protocol.js';
import { McpHttpTransport, McpTransportError } from './http-client.js';
import { callOffscreen } from '../userscripts/offscreen.js';

const SERVERS_KEY = 'mcp:servers';
const BRIDGE_KEY = 'mcp:bridge';
const AUDIT_KEY = 'mcp:audit';
const DEFAULT_BRIDGE_URL = 'http://127.0.0.1:8765';

let queue = Promise.resolve();
function withLock(fn) {
  const p = queue.then(fn, fn);
  queue = p.catch(() => {});
  return p;
}

const connections = new Map();
const agentToolMap = new Map();
let refreshing = new Set();

function now() { return Date.now(); }
function makeId() { return crypto.randomUUID(); }
function randomToken() { return crypto.randomUUID().replace(/-/g, ''); }

async function readServers() {
  const data = await chrome.storage.local.get(SERVERS_KEY);
  const raw = data[SERVERS_KEY];
  if (!raw || typeof raw !== 'object') return { order: [], entries: {} };
  return {
    order: Array.isArray(raw.order) ? raw.order : [],
    entries: raw.entries && typeof raw.entries === 'object' ? raw.entries : {},
  };
}

async function writeServers(store) {
  await chrome.storage.local.set({ [SERVERS_KEY]: store });
}

async function getServer(id) {
  const store = await readServers();
  return store.entries[id] || null;
}

async function saveServerEntry(server) {
  return withLock(async () => {
    const store = await readServers();
    if (!store.entries[server.id]) store.order.push(server.id);
    store.entries[server.id] = server;
    await writeServers(store);
    return server;
  });
}

async function readBridge() {
  const data = await chrome.storage.local.get(BRIDGE_KEY);
  const raw = data[BRIDGE_KEY];
  let url = DEFAULT_BRIDGE_URL;
  let token = '';
  if (raw && typeof raw === 'object') {
    try {
      const parsed = new URL(String(raw.url || DEFAULT_BRIDGE_URL));
      if (parsed.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(parsed.hostname)) {
        url = parsed.toString().replace(/\/$/, '');
      }
    } catch { /* ignore */ }
    token = String(raw.token || '');
  }
  if (!token) {
    token = randomToken();
    await chrome.storage.local.set({ [BRIDGE_KEY]: { url, token } });
  }
  return { url, token };
}

function publicServer(server) {
  if (!server) return null;
  const { headers, env, ...rest } = server;
  return {
    ...rest,
    headerNames: Object.keys(headers || {}),
    envNames: Object.keys(env || {}),
  };
}

function secretsOf(server) {
  return [
    ...Object.values(server?.headers || {}),
    ...Object.values(server?.env || {}),
  ].filter(Boolean).map(String);
}

function cleanError(error, server) {
  const text = String(error?.message || error || 'Erro MCP');
  return redactSecrets(text, secretsOf(server)).slice(0, 600);
}

function transportErrorCode(error) {
  return error?.code || 'MCP_ERROR';
}

function buildHttpTransport(server) {
  return new McpHttpTransport(server);
}

class StdioBridgeTransport {
  constructor(server, bridge) {
    this.server = server;
    this.bridge = bridge;
    this.kind = 'stdio';
  }

  async call(action, payload = {}, timeoutMs = 30000) {
    const ms = timeoutMs || Number(this.server.timeoutMs) || 30000;
    let res;
    try {
      res = await fetch(`${this.bridge.url}/rpc`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.bridge.token}`,
        },
        body: JSON.stringify({ action, serverId: this.server.id, ...payload }),
        signal: AbortSignal.timeout(ms + 5000),
      });
    } catch (e) {
      throw new McpTransportError('MCP_BRIDGE_OFFLINE', `Bridge local MCP offline em ${this.bridge.url}. Inicie com: node mcp/bridge.mjs --port ${new URL(this.bridge.url).port || 8765} --token <token>`);
    }
    if (res.status === 401 || res.status === 403) {
      throw new McpTransportError('MCP_BRIDGE_AUTH', 'Bridge MCP recusou o token local');
    }
    let data;
    try { data = await res.json(); } catch { throw new McpTransportError('MCP_BRIDGE_ERROR', 'Resposta invalida do bridge MCP'); }
    if (!res.ok || data.ok === false) {
      const msg = String(data.error || `Bridge MCP retornou HTTP ${res.status}`);
      const code = /timeout/i.test(msg) ? 'MCP_TIMEOUT' : /token|auth/i.test(msg) ? 'MCP_BRIDGE_AUTH' : 'MCP_TOOL_ERROR';
      throw new McpTransportError(code, msg, { data: data.data });
    }
    return data;
  }

  async request(method, params = {}, { timeoutMs } = {}) {
    const data = await this.call('request', { method, params, timeoutMs }, timeoutMs);
    return data.result ?? null;
  }

  async notify(method, params = {}) {
    await this.call('request', { method, params, notification: true });
    return null;
  }
}

async function initTransport(transport, server) {
  if (transport.kind === 'stdio') {
    await transport.call('start', {
      config: {
        command: server.command,
        args: server.args || [],
        env: server.env || {},
        cwd: server.cwd || '',
      },
    });
  } else {
    const checked = validateHttpUrl(server.url);
    if (!checked.ok) throw new McpTransportError('MCP_INVALID_URL', checked.error);
  }
  const init = await transport.request('initialize', {
    protocolVersion: MCP_PROTOCOL_VERSION,
    capabilities: {},
    clientInfo: MCP_CLIENT_INFO,
  });
  await transport.notify('notifications/initialized', {});
  return init;
}

async function listCapabilities(transport, server) {
  let rawTools = [];
  let toolsError = null;
  try {
    const res = await transport.request('tools/list', {});
    rawTools = res?.tools || [];
  } catch (e) {
    toolsError = e;
  }
  if (toolsError) throw toolsError;
  let rawResources = [];
  let rawPrompts = [];
  let hasResources = false;
  let hasPrompts = false;
  try {
    const res = await transport.request('resources/list', {});
    rawResources = res?.resources || [];
    hasResources = true;
  } catch { /* capability opcional */ }
  try {
    const res = await transport.request('prompts/list', {});
    rawPrompts = res?.prompts || [];
    hasPrompts = true;
  } catch { /* capability opcional */ }
  return {
    tools: normalizeMcpTools(server, rawTools),
    resources: normalizeMcpResources(server, rawResources),
    prompts: normalizeMcpPrompts(server, rawPrompts),
    capabilities: { tools: true, resources: hasResources, prompts: hasPrompts },
  };
}

async function connectSse(server, transport) {
  try {
    if (transport.kind === 'stdio') {
      const bridge = await readBridge();
      await callOffscreen({
        type: 'offscreen.mcpSseConnect',
        id: `server:${server.id}`,
        url: `${bridge.url}/events`,
        headers: { Authorization: `Bearer ${bridge.token}` },
      });
    } else if (transport.sessionId) {
      await callOffscreen({
        type: 'offscreen.mcpSseConnect',
        id: `server:${server.id}`,
        url: server.url,
        headers: { ...normalizeHeaders(server.headers), 'Mcp-Session-Id': transport.sessionId },
      });
    }
  } catch { /* notificacoes sao opcionais */ }
}

async function disconnectSse(serverId) {
  try {
    await callOffscreen({ type: 'offscreen.mcpSseDisconnect', id: `server:${serverId}` });
  } catch { /* ignore */ }
}

async function disconnectServerInternal(server, { persist = true } = {}) {
  const conn = connections.get(server.id);
  connections.delete(server.id);
  await disconnectSse(server.id);
  if (conn?.transport?.kind === 'stdio') {
    try {
      const bridge = await readBridge();
      await fetch(`${bridge.url}/rpc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bridge.token}` },
        body: JSON.stringify({ action: 'stop', serverId: server.id }),
        signal: AbortSignal.timeout(5000),
      });
    } catch { /* bridge pode estar offline */ }
  }
  if (persist) {
    const current = await getServer(server.id);
    if (current) {
      current.status = 'offline';
      current.lastError = null;
      current.updatedAt = now();
      await saveServerEntry(current);
    }
  }
}

async function connectServerInternal(id, { persist = true } = {}) {
  const server = await getServer(id);
  if (!server) throw new Error('Servidor MCP nao encontrado');
  if (connections.has(id)) await disconnectServerInternal(server, { persist: false });
  let transport;
  try {
    const bridge = await readBridge();
    transport = server.transport === 'stdio'
      ? new StdioBridgeTransport(server, bridge)
      : buildHttpTransport(server);
    await initTransport(transport, server);
    const caps = await listCapabilities(transport, server);
    connections.set(id, { transport });
    const updated = {
      ...server,
      status: 'connected',
      lastError: null,
      lastConnectedAt: now(),
      updatedAt: now(),
      tools: caps.tools,
      resources: caps.resources,
      prompts: caps.prompts,
      capabilities: caps.capabilities,
    };
    if (persist) await saveServerEntry(updated);
    await connectSse(updated, transport);
    return updated;
  } catch (e) {
    try {
      if (transport?.kind === 'stdio') {
        const bridge = await readBridge();
        await fetch(`${bridge.url}/rpc`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bridge.token}` },
          body: JSON.stringify({ action: 'stop', serverId: id }),
          signal: AbortSignal.timeout(3000),
        }).catch(() => {});
      }
    } catch { /* ignore */ }
    const failed = {
      ...server,
      status: 'error',
      lastError: cleanError(e, server),
      errorCode: transportErrorCode(e),
      updatedAt: now(),
    };
    if (persist) await saveServerEntry(failed);
    return failed;
  }
}

async function refreshCapabilities(serverId) {
  const conn = connections.get(serverId);
  if (!conn || refreshing.has(serverId)) return;
  refreshing.add(serverId);
  try {
    const server = await getServer(serverId);
    if (!server) return;
    const caps = await listCapabilities(conn.transport, server);
    const updated = {
      ...server,
      tools: caps.tools,
      resources: caps.resources,
      prompts: caps.prompts,
      capabilities: caps.capabilities,
      updatedAt: now(),
    };
    await saveServerEntry(updated);
  } catch (e) {
    const server = await getServer(serverId);
    if (server) {
      server.lastError = cleanError(e, server);
      server.updatedAt = now();
      await saveServerEntry(server);
    }
  } finally {
    refreshing.delete(serverId);
  }
}

export async function handleMcpEvent(msg) {
  if (!msg || msg.type !== 'mcp.sseEvent') return;
  const routeId = String(msg.id || '');
  if (!routeId.startsWith('server:')) return;
  const serverId = routeId.slice('server:'.length);
  let message = msg.message || {};
  let eventServerId = serverId;
  if (message && message.message && message.serverId) {
    eventServerId = String(message.serverId);
    message = message.message;
  }
  if (eventServerId !== serverId) return;
  const method = String(message?.method || '');
  if (method === 'notifications/tools/list_changed' || method === 'notifications/resources/list_changed' || method === 'notifications/prompts/list_changed') {
    refreshCapabilities(serverId).catch(() => {});
  } else if (method === 'notifications/sideagent/error' || method === 'notifications/sideagent/exit') {
    const server = await getServer(serverId).catch(() => null);
    if (server) {
      server.status = 'error';
      const detail = message?.params?.error || message?.params?.stderr || `Processo MCP encerrado (code=${message?.params?.code})`;
      server.lastError = cleanError(detail, server);
      server.updatedAt = now();
      await saveServerEntry(server).catch(() => {});
    }
    connections.delete(serverId);
  }
}

async function pushAudit(entry) {
  try {
    const data = await chrome.storage.local.get(AUDIT_KEY);
    const list = Array.isArray(data[AUDIT_KEY]) ? data[AUDIT_KEY] : [];
    list.push({ ts: now(), ...entry });
    await chrome.storage.local.set({ [AUDIT_KEY]: list.slice(-100) });
  } catch { /* ignore */ }
}

function validateServerInput(input) {
  const errors = [];
  const transport = input?.transport === 'stdio' ? 'stdio' : 'http';
  const name = String(input?.name || '').trim();
  if (!name) errors.push('Nome do servidor obrigatorio');
  if (name.length > 60) errors.push('Nome muito longo');
  const timeoutMs = Number(input?.timeoutMs) || 30000;
  if (timeoutMs < 1000 || timeoutMs > 120000) errors.push('Timeout deve ficar entre 1000 e 120000 ms');
  const base = {
    name,
    transport,
    enabled: input?.enabled !== false,
    timeoutMs,
    headers: normalizeHeaders(input?.headers),
    command: '',
    args: [],
    env: {},
    cwd: '',
    url: '',
    policies: normalizeServerPolicy(input?.policies),
  };
  if (transport === 'http') {
    const checked = validateHttpUrl(input?.url);
    if (!checked.ok) errors.push(checked.error);
    else base.url = checked.url;
  } else {
    base.command = String(input?.command || '').trim();
    if (!base.command) errors.push('Comando obrigatorio para transporte stdio');
    base.args = Array.isArray(input?.args) ? input.args.map((a) => String(a)) : [];
    base.env = normalizeStringMap(input?.env);
    base.cwd = String(input?.cwd || '').trim();
  }
  return { errors, value: base };
}

async function handleSaveServer(msg) {
  const input = msg.server || {};
  const id = input.id ? String(input.id) : null;
  const existing = id ? await getServer(id) : null;
  if (id && !existing) return { ok: false, error: 'Servidor MCP nao encontrado' };
  const trimmed = {
    ...input,
    headers: input.headers ?? existing?.headers ?? {},
    env: input.env ?? existing?.env ?? {},
    policies: input.policies ?? existing?.policies ?? {},
  };
  const { errors, value } = validateServerInput(trimmed);
  if (errors.length) return { ok: false, error: errors.join('; ') };
  const store = await readServers();
  const dup = store.order.find((key) => key !== id && String(store.entries[key]?.name || '').toLowerCase() === value.name.toLowerCase());
  if (dup) return { ok: false, error: `Ja existe um servidor MCP chamado "${value.name}"` };
  const ts = now();
  const server = {
    ...existing,
    ...value,
    id: existing?.id || makeId(),
    status: existing?.status === 'connected' ? 'offline' : (existing?.status || 'offline'),
    lastError: null,
    lastConnectedAt: existing?.lastConnectedAt || null,
    tools: existing?.tools || [],
    resources: existing?.resources || [],
    prompts: existing?.prompts || [],
    capabilities: existing?.capabilities || { tools: true, resources: false, prompts: false },
    createdAt: existing?.createdAt || ts,
    updatedAt: ts,
  };
  await saveServerEntry(server);
  if (existing && connections.has(server.id)) {
    await disconnectServerInternal(existing, { persist: false });
  }
  let result = server;
  if (server.enabled) result = await connectServerInternal(server.id);
  return { ok: true, server: publicServer(result), error: result.status === 'error' ? result.lastError : null };
}

async function handleConnect(msg) {
  const server = await connectServerInternal(String(msg.id || ''));
  return {
    ok: server.status === 'connected',
    server: publicServer(server),
    error: server.status === 'connected' ? null : server.lastError,
  };
}

async function handleList() {
  const bridge = await readBridge();
  const store = await readServers();
  const servers = store.order.map((id) => store.entries[id]).filter(Boolean).map(publicServer);
  const data = await chrome.storage.local.get(AUDIT_KEY);
  return { ok: true, servers, bridge, audit: Array.isArray(data[AUDIT_KEY]) ? data[AUDIT_KEY].slice(-50) : [] };
}

async function getConnectedTransport(server) {
  const conn = connections.get(server.id);
  if (conn) return conn;
  if (!server.enabled) throw new McpTransportError('MCP_SERVER_OFFLINE', `Servidor MCP "${server.name}" esta desativado`);
  const reconnected = await connectServerInternal(server.id, { persist: true });
  if (reconnected.status !== 'connected') {
    throw new McpTransportError(reconnected.errorCode || 'MCP_SERVER_OFFLINE', reconnected.lastError || `Servidor MCP "${server.name}" offline`);
  }
  return connections.get(server.id);
}

function findServerInStore(store, ref) {
  const target = String(ref || '').trim().toLowerCase();
  if (!target) return null;
  const id = store.order.find((key) => key === ref || String(store.entries[key]?.name || '').toLowerCase() === target);
  return id ? store.entries[id] : null;
}

async function executeToolOnServer(server, toolName, args, { audit = true } = {}) {
  const tool = (server.tools || []).find((t) => t.name === toolName);
  if (!tool) return { ok: false, error: `Tool "${toolName}" nao encontrada no servidor "${server.name}"`, code: 'MCP_TOOL_ERROR' };
  const policy = mcpPolicyDecision(tool, server.policies);
  if (policy === 'deny') {
    if (audit) pushAudit({ serverId: server.id, serverName: server.name, tool: toolName, decision: 'deny', ok: false, error: 'Bloqueada por politica' }).catch(() => {});
    return { ok: false, error: `Tool MCP "${toolName}" bloqueada pela politica do servidor "${server.name}"`, code: 'MCP_POLICY_DENIED' };
  }
  try {
    const conn = await getConnectedTransport(server);
    const result = await conn.transport.request('tools/call', { name: toolName, arguments: args || {} }, { timeoutMs: server.timeoutMs });
    const text = mcpContentToText(result, 12000);
    const success = result?.isError !== true;
    if (audit) pushAudit({ serverId: server.id, serverName: server.name, tool: toolName, decision: 'asked_or_allowed', ok: success, error: success ? null : text.slice(0, 300) }).catch(() => {});
    return { ok: true, success, content: text, isError: result?.isError === true };
  } catch (e) {
    const error = cleanError(e, server);
    if (audit) pushAudit({ serverId: server.id, serverName: server.name, tool: toolName, decision: 'asked_or_allowed', ok: false, error: error.slice(0, 300) }).catch(() => {});
    return { ok: false, error, code: transportErrorCode(e) };
  }
}

async function handleAgentTools() {
  const store = await readServers();
  const tools = [];
  const toolInfo = {};
  const warnings = [];
  agentToolMap.clear();
  for (const id of store.order) {
    let server = store.entries[id];
    if (!server || server.enabled === false) continue;
    let conn = connections.get(id);
    if (!conn) {
      const connected = await connectServerInternal(id);
      if (connected.status !== 'connected') {
        warnings.push(`MCP "${server.name}" indisponivel: ${connected.lastError || 'offline'}`);
        continue;
      }
      server = connected;
    }
    for (const tool of server.tools || []) {
      if (!tool.agentName || agentToolMap.has(tool.agentName)) continue;
      agentToolMap.set(tool.agentName, { serverId: server.id, toolName: tool.name });
      tools.push(...toAgentMcpTools(server, [tool]));
      toolInfo[tool.agentName] = {
        serverId: server.id,
        serverName: server.name,
        toolName: tool.name,
        description: tool.description,
        policy: mcpPolicyDecision(tool, server.policies),
        annotations: tool.annotations,
      };
    }
  }
  return { ok: true, tools, toolInfo, warnings };
}

function rebuildAgentToolMapFromStore(store) {
  for (const id of store.order) {
    const server = store.entries[id];
    if (!server) continue;
    for (const tool of server.tools || []) {
      if (tool.agentName && !agentToolMap.has(tool.agentName)) {
        agentToolMap.set(tool.agentName, { serverId: server.id, toolName: tool.name });
      }
    }
  }
}

async function resolveAgentTool(name) {
  let entry = agentToolMap.get(name);
  if (!entry) {
    rebuildAgentToolMapFromStore(await readServers());
    entry = agentToolMap.get(name);
  }
  if (!entry) return null;
  const server = await getServer(entry.serverId);
  if (!server) return null;
  return { server, ...entry };
}

function parseAgentToolArgs(rawArgs) {
  if (rawArgs == null) return {};
  if (typeof rawArgs === 'string') {
    try { return JSON.parse(rawArgs || '{}'); } catch { return {}; }
  }
  return rawArgs;
}

async function handleCallAgentTool(toolCall) {
  const name = toolCall?.function?.name;
  const resolved = await resolveAgentTool(name);
  if (!resolved) return { ok: false, error: `Tool MCP "${name}" nao encontrada`, code: 'MCP_TOOL_NOT_FOUND' };
  return executeToolOnServer(resolved.server, resolved.toolName, parseAgentToolArgs(toolCall?.function?.arguments));
}

async function handleReadResource(serverRef, uri) {
  const store = await readServers();
  const server = findServerInStore(store, serverRef);
  if (!server) return { ok: false, error: `Servidor MCP "${serverRef}" nao encontrado` };
  try {
    const conn = await getConnectedTransport(server);
    const result = await conn.transport.request('resources/read', { uri });
    const contents = Array.isArray(result?.contents) ? result.contents : [];
    const text = contents.map((c) => c?.text != null ? String(c.text) : `[${c?.mimeType || 'binario'} ${c?.uri || ''}]`).join('\n').slice(0, 12000);
    return { ok: true, server: server.name, uri, content: text };
  } catch (e) {
    return { ok: false, error: cleanError(e, server) };
  }
}

async function handleGetPrompt(serverRef, name, args) {
  const store = await readServers();
  const server = findServerInStore(store, serverRef);
  if (!server) return { ok: false, error: `Servidor MCP "${serverRef}" nao encontrado` };
  try {
    const conn = await getConnectedTransport(server);
    const result = await conn.transport.request('prompts/get', { name, arguments: args || {} });
    const messages = (Array.isArray(result?.messages) ? result.messages : []).map((m) => {
      const content = m?.content;
      const text = content?.type === 'text' ? content.text : (typeof content === 'string' ? content : JSON.stringify(content));
      return { role: m?.role || 'user', text: String(text || '') };
    });
    const content = messages.map((m) => `${m.role}: ${m.text}`).join('\n\n').slice(0, 12000);
    return { ok: true, server: server.name, name, description: result?.description || '', content };
  } catch (e) {
    return { ok: false, error: cleanError(e, server) };
  }
}

async function handleListResources(serverRef = '') {
  const store = await readServers();
  const servers = serverRef ? [findServerInStore(store, serverRef)].filter(Boolean) : store.order.map((id) => store.entries[id]).filter(Boolean);
  const resources = servers.filter((s) => s.enabled !== false).flatMap((s) => (s.resources || []).map((r) => ({ ...r, server: s.name })));
  return { ok: true, resources };
}

async function handleListPrompts(serverRef = '') {
  const store = await readServers();
  const servers = serverRef ? [findServerInStore(store, serverRef)].filter(Boolean) : store.order.map((id) => store.entries[id]).filter(Boolean);
  const prompts = servers.filter((s) => s.enabled !== false).flatMap((s) => (s.prompts || []).map((p) => ({ ...p, server: s.name })));
  return { ok: true, prompts };
}

async function handleBridgeTest() {
  const bridge = await readBridge();
  try {
    const res = await fetch(`${bridge.url}/health`, {
      headers: { Authorization: `Bearer ${bridge.token}` },
      signal: AbortSignal.timeout(3000),
    });
    if (res.status === 401 || res.status === 403) return { ok: false, error: 'Token do bridge invalido' };
    if (!res.ok) return { ok: false, error: `Bridge retornou HTTP ${res.status}` };
    return { ok: true, bridge };
  } catch (e) {
    return { ok: false, error: `Bridge local offline em ${bridge.url}: ${String(e?.message || e)}`, bridge };
  }
}

async function handleBridgeSave(msg) {
  const checked = validateHttpUrl(msg.url || DEFAULT_BRIDGE_URL);
  if (!checked.ok) return { ok: false, error: checked.error };
  const u = new URL(checked.url);
  if (!['127.0.0.1', 'localhost', '[::1]', '::1'].includes(u.hostname)) {
    return { ok: false, error: 'Bridge local deve apontar para localhost' };
  }
  if (u.protocol !== 'http:') return { ok: false, error: 'Bridge local deve usar http:// em localhost' };
  const token = String(msg.token || '').trim() || randomToken();
  const bridge = { url: checked.url.replace(/\/$/, ''), token };
  await chrome.storage.local.set({ [BRIDGE_KEY]: bridge });
  return { ok: true, bridge };
}

export async function handleMcpCommand(msg) {
  const action = String(msg?.action || '');
  try {
    switch (action) {
      case 'list': return handleList();
      case 'get': {
        const server = await getServer(String(msg.id || ''));
        return server ? { ok: true, server: publicServer(server) } : { ok: false, error: 'Servidor MCP nao encontrado' };
      }
      case 'save': return handleSaveServer(msg);
      case 'delete': {
        const server = await getServer(String(msg.id || ''));
        if (!server) return { ok: false, error: 'Servidor MCP nao encontrado' };
        await disconnectServerInternal(server, { persist: false });
        return withLock(async () => {
          const store = await readServers();
          delete store.entries[server.id];
          store.order = store.order.filter((id) => id !== server.id);
          await writeServers(store);
          return { ok: true };
        });
      }
      case 'setEnabled': {
        const server = await getServer(String(msg.id || ''));
        if (!server) return { ok: false, error: 'Servidor MCP nao encontrado' };
        server.enabled = Boolean(msg.enabled);
        server.updatedAt = now();
        await saveServerEntry(server);
        if (server.enabled) return handleConnect({ id: server.id });
        await disconnectServerInternal(server, { persist: true });
        return { ok: true, server: publicServer(await getServer(server.id)) };
      }
      case 'connect': return handleConnect(msg);
      case 'disconnect': {
        const server = await getServer(String(msg.id || ''));
        if (!server) return { ok: false, error: 'Servidor MCP nao encontrado' };
        await disconnectServerInternal(server, { persist: true });
        return { ok: true, server: publicServer(await getServer(server.id)) };
      }
      case 'getBridge': {
        const bridge = await readBridge();
        return { ok: true, bridge };
      }
      case 'saveBridge': return handleBridgeSave(msg);
      case 'testBridge': return handleBridgeTest();
      case 'agentTools': return handleAgentTools();
      case 'callTool': {
        if (msg.toolCall) return handleCallAgentTool(msg.toolCall);
        const server = await getServer(String(msg.serverId || ''));
        if (!server) return { ok: false, error: 'Servidor MCP nao encontrado' };
        return executeToolOnServer(server, String(msg.toolName || ''), msg.arguments || {});
      }
      case 'setPolicy': {
        const server = await getServer(String(msg.id || ''));
        if (!server) return { ok: false, error: 'Servidor MCP nao encontrado' };
        const policy = String(msg.policy || 'ask');
        if (!['ask', 'allow', 'deny'].includes(policy)) return { ok: false, error: 'Politica invalida' };
        server.policies = { ...(server.policies || {}), [String(msg.toolName || '')]: policy };
        server.updatedAt = now();
        await saveServerEntry(server);
        return { ok: true, server: publicServer(server) };
      }
      case 'listServers': return handleList();
      case 'listResources': return handleListResources(msg.server || '');
      case 'readResource': return handleReadResource(msg.server, String(msg.uri || ''));
      case 'listPrompts': return handleListPrompts(msg.server || '');
      case 'getPrompt': return handleGetPrompt(msg.server, String(msg.name || ''), msg.arguments || {});
      default: return { ok: false, error: `Acao MCP desconhecida: ${action}` };
    }
  } catch (e) {
    return { ok: false, error: String(e?.message || e), code: e?.code || 'MCP_ERROR' };
  }
}
