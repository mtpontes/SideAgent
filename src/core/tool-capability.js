// Capability de tool calling por provider/modelo: chaves, classificacao e filtros.
import { ProviderError } from './provider-errors.js';

export const PROBE_TOOL = {
  type: 'function',
  function: {
    name: 'ping',
    description: 'Retorna pong. Use esta ferramenta quando solicitado.',
    parameters: {
      type: 'object',
      properties: { value: { type: 'string', description: 'Valor de teste' } },
      required: ['value'],
    },
  },
};

export const PROBE_MESSAGES = [
  { role: 'system', content: 'Voce e um assistente. Quando o usuario pedir para usar uma ferramenta, chame a ferramenta solicitada com os argumentos pedidos.' },
  { role: 'user', content: 'Chame a ferramenta ping com o valor "ok".' },
];

const SKILL_TOOL_NAMES = new Set([
  'list_skills', 'read_skill', 'read_skill_file',
  'create_skill', 'update_skill', 'delete_skill', 'toggle_skill',
]);
const MCP_HELPER_TOOL_NAMES = new Set([
  'list_mcp_servers', 'list_mcp_resources', 'read_mcp_resource',
  'list_mcp_prompts', 'get_mcp_prompt',
]);

export function isExtendedToolName(name) {
  const n = String(name || '');
  return SKILL_TOOL_NAMES.has(n) || MCP_HELPER_TOOL_NAMES.has(n) || n.startsWith('mcp__');
}

export function capabilityKey(providerId, model, endpoint = '') {
  return `${String(providerId || '')}::${String(model || '')}${endpoint ? `@${endpoint}` : ''}`;
}

export function normalizeCapabilityRecord(record) {
  if (!record || typeof record !== 'object') return null;
  if (record.supported !== true && record.supported !== false) return null;
  return {
    supported: record.supported,
    source: record.source || 'probe',
    reason: record.reason || (record.supported ? 'tool_use' : 'unknown'),
    error: record.error || null,
    testedAt: Number(record.testedAt) || 0,
    providerId: record.providerId || '',
    model: record.model || '',
  };
}

export function normalizeCapabilityMap(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [key, value] of Object.entries(raw)) {
    const rec = normalizeCapabilityRecord(value);
    if (rec) out[key] = rec;
  }
  return out;
}

export function capabilityLabel(record) {
  if (!record) return 'desconhecido';
  if (record.supported) return 'suportado';
  return 'nao suportado';
}

export function classifyProbeResponse(response) {
  if (response && Array.isArray(response.tool_calls) && response.tool_calls.length > 0) {
    const ping = response.tool_calls.some((tc) => tc?.function?.name === 'ping');
    if (ping) return { supported: true, reason: 'tool_use' };
    return { supported: true, reason: 'tool_calls_emitted' };
  }
  return { supported: false, reason: 'no_tool_use' };
}

export function classifyCapabilityError(error) {
  if (error instanceof ProviderError || error?.code) {
    if (error.code === 'TOOLS_UNSUPPORTED') return { supported: false, reason: 'api_rejected_tools', error: error.message };
    if (error.code === 'AUTH_ERROR' || error.code === 'MODEL_NOT_FOUND' || error.code === 'RATE_LIMIT'
      || error.code === 'PROVIDER_SERVER_ERROR' || error.code === 'CONTEXT_LENGTH_EXCEEDED') {
      return { supported: null, reason: error.code, error: error.message };
    }
    return { supported: null, reason: 'probe_error', error: error.message || String(error) };
  }
  return { supported: null, reason: 'probe_error', error: String(error?.message || error) };
}

export function filterToolsForCapability(capability, tools) {
  if (capability !== 'unsupported') return tools;
  return tools.filter((t) => !isExtendedToolName(t?.function?.name));
}

export function filterSkillsIndexForCapability(capability, indexText) {
  if (capability === 'unsupported') return '';
  return indexText || '';
}
