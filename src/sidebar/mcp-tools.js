// Tools MCP do agente: roteia tools dinamicas (mcp__...) e helpers de resources/prompts.
import { MSG } from '../shared/constants.js';

const HELPERS = new Set([
  'list_mcp_servers', 'list_mcp_resources', 'read_mcp_resource',
  'list_mcp_prompts', 'get_mcp_prompt',
]);

export function isMcpHelperTool(name) {
  return HELPERS.has(name);
}

export function isMcpDynamicTool(name) {
  return String(name || '').startsWith('mcp__');
}

function parseArgs(toolCall) {
  const raw = toolCall?.function?.arguments;
  if (raw == null) return {};
  if (typeof raw === 'string') {
    try { return JSON.parse(raw || '{}'); } catch { return {}; }
  }
  return raw;
}

function truncate(text, max = 12000) {
  const s = String(text ?? '');
  return s.length > max ? `${s.slice(0, max)}\n... [truncado]` : s;
}

async function mcpCmd(action, payload = {}) {
  const res = await chrome.runtime.sendMessage({ type: MSG.MCP_CMD, action, ...payload });
  if (!res) throw new Error('Sem resposta do background MCP');
  if (res.ok === false) throw new Error(res.error || 'Falha no comando MCP');
  return res;
}

export async function executeMcpTool(toolCall, _ctx = {}) {
  const name = toolCall?.function?.name;
  const args = parseArgs(toolCall);
  try {
    if (isMcpDynamicTool(name)) {
      const res = await chrome.runtime.sendMessage({ type: MSG.MCP_CMD, action: 'callTool', toolCall });
      if (!res) return { success: false, error: 'Sem resposta do background MCP' };
      if (res.ok === false) return { success: false, error: res.error || 'Falha na tool MCP', code: res.code || 'MCP_TOOL_ERROR' };
      return {
        success: res.success !== false,
        untrusted: true,
        source: 'mcp',
        content: truncate(res.content || ''),
        ...(res.isError ? { error: truncate(res.content || 'Tool MCP retornou erro') } : {}),
      };
    }
    switch (name) {
      case 'list_mcp_servers': {
        const res = await mcpCmd('listServers');
        return {
          success: true,
          untrusted: true,
          servers: (res.servers || []).map((s) => ({
            id: s.id,
            name: s.name,
            transport: s.transport,
            enabled: s.enabled !== false,
            status: s.status || 'offline',
            lastError: s.lastError || null,
            toolCount: (s.tools || []).length,
            resourceCount: (s.resources || []).length,
            promptCount: (s.prompts || []).length,
            capabilities: s.capabilities || null,
          })),
        };
      }
      case 'list_mcp_resources': {
        const res = await mcpCmd('listResources', { server: args.server || '' });
        return { success: true, untrusted: true, resources: (res.resources || []).map((r) => ({
          server: r.server, uri: r.uri, name: r.name, description: truncate(r.description, 400), mimeType: r.mimeType,
        })) };
      }
      case 'read_mcp_resource': {
        if (!args.server || !args.uri) return { success: false, error: 'read_mcp_resource requer server e uri' };
        const res = await mcpCmd('readResource', { server: String(args.server), uri: String(args.uri) });
        return { success: true, untrusted: true, server: res.server, uri: res.uri, content: truncate(res.content || '') };
      }
      case 'list_mcp_prompts': {
        const res = await mcpCmd('listPrompts', { server: args.server || '' });
        return { success: true, untrusted: true, prompts: (res.prompts || []).map((p) => ({
          server: p.server, name: p.name, description: truncate(p.description, 400), arguments: p.arguments || [],
        })) };
      }
      case 'get_mcp_prompt': {
        if (!args.server || !args.name) return { success: false, error: 'get_mcp_prompt requer server e name' };
        const res = await mcpCmd('getPrompt', { server: String(args.server), name: String(args.name), arguments: args.arguments || {} });
        return { success: true, untrusted: true, server: res.server, name: res.name, description: truncate(res.description, 400), content: truncate(res.content || '') };
      }
      default:
        return { success: false, error: `Tool MCP nao suportada: ${name}` };
    }
  } catch (e) {
    return { success: false, error: String(e?.message || e) };
  }
}
