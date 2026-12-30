// Contexto por modelo: catalogo/deteccao de janela, estimativa de tokens e orcamento.
// Modulo puro (sem DOM/chrome) usado pelo loop do agente e pela UI/diagnostico.
import { PAGE_CONTEXT_PREFIX } from '../shared/constants.js';

export const DEFAULT_LOCAL_CONTEXT = 32000;
export const DEFAULT_CLOUD_CONTEXT = 128000;
export const DEFAULT_MAX_OUTPUT = 4096;
export const DEFAULT_MARGIN_RATIO = 0.15;
export const MIN_CONTEXT_WINDOW = 512;
export const MAX_CONTEXT_WINDOW = 10000000;

export const MODEL_CATALOG = [
  { re: /gpt-5/i, contextWindow: 400000 },
  { re: /gpt-4\.1|gpt-4o|gpt-4-turbo|chat-latest/i, contextWindow: 128000 },
  { re: /gpt-3\.5/i, contextWindow: 16385 },
  { re: /(^|[^a-z0-9])o[134]([^0-9]|$)/i, contextWindow: 200000 },
  { re: /claude/i, contextWindow: 200000 },
  { re: /gemini/i, contextWindow: 1048576 },
  { re: /llama-?3\.[123]/i, contextWindow: 131072 },
  { re: /llama-?3/i, contextWindow: 8192 },
  { re: /qwen/i, contextWindow: 32768 },
  { re: /deepseek/i, contextWindow: 65536 },
  { re: /mistral|mixtral/i, contextWindow: 32768 },
  { re: /gemma-?3/i, contextWindow: 131072 },
  { re: /gemma-?2/i, contextWindow: 8192 },
  { re: /command-r/i, contextWindow: 131072 },
  { re: /phi-?3/i, contextWindow: 131072 },
];

const CORE_PAGE_TOOLS = new Set([
  'get_page_context', 'execute_script', 'click', 'type', 'extract_text', 'screenshot',
  'get_selected_elements', 'wait_for', 'hover', 'press_key', 'scroll', 'select_option',
  'extract_links', 'extract_table',
]);
const USERSCRIPT_TOOLS = new Set([
  'get_scripts', 'get_script', 'create_script', 'update_script', 'delete_script',
  'toggle_script', 'check_update', 'apply_update', 'get_script_diff', 'get_script_logs',
]);
const SKILL_TOOLS = new Set([
  'list_skills', 'read_skill', 'read_skill_file', 'create_skill', 'update_skill',
  'delete_skill', 'toggle_skill',
]);
const MCP_HELPER_TOOLS = new Set([
  'list_mcp_servers', 'list_mcp_resources', 'read_mcp_resource', 'list_mcp_prompts', 'get_mcp_prompt',
]);

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

export function extractContextWindowFromModelObject(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const candidates = [
    obj.context_length, obj.contextLength, obj.context_window, obj.contextWindow,
    obj.max_context_length, obj.maxContextLength, obj.max_input_tokens, obj.maxInputTokens,
    obj.inputTokenLimit, obj.input_token_limit, obj.top_provider?.context_length,
    obj.top_provider?.contextLength, obj.meta?.context_length, obj.details?.context_length,
  ];
  for (const value of candidates) {
    const n = Number(value);
    if (Number.isFinite(n) && n >= MIN_CONTEXT_WINDOW && n <= MAX_CONTEXT_WINDOW) return Math.trunc(n);
  }
  return null;
}

export function normalizeModelOverride(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  if (raw.contextWindow != null && raw.contextWindow !== '') {
    const n = Number(raw.contextWindow);
    if (Number.isFinite(n) && n >= MIN_CONTEXT_WINDOW && n <= MAX_CONTEXT_WINDOW) out.contextWindow = Math.trunc(n);
  }
  if (raw.maxOutputTokens != null && raw.maxOutputTokens !== '') {
    const n = Number(raw.maxOutputTokens);
    if (Number.isFinite(n) && n >= 64 && n <= MAX_CONTEXT_WINDOW) out.maxOutputTokens = Math.trunc(n);
  }
  if (raw.maxInputTokens != null && raw.maxInputTokens !== '') {
    const n = Number(raw.maxInputTokens);
    if (Number.isFinite(n) && n >= MIN_CONTEXT_WINDOW && n <= MAX_CONTEXT_WINDOW) out.maxInputTokens = Math.trunc(n);
  }
  return Object.keys(out).length ? out : null;
}

export function normalizeDiscoveredMeta(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const contextWindow = extractContextWindowFromModelObject(raw);
  return contextWindow ? { contextWindow } : null;
}

export function catalogContextWindow(modelId) {
  const id = String(modelId || '');
  if (!id) return null;
  for (const item of MODEL_CATALOG) {
    if (item.re.test(id)) return item.contextWindow;
  }
  return null;
}

export function resolveModelMeta({
  providerId = '', modelId = '', local = false, discovered = null, override = null, now = Date.now(),
} = {}) {
  const id = String(modelId || '');
  const provider = String(providerId || '');
  const ov = normalizeModelOverride(override);
  const disc = normalizeDiscoveredMeta(discovered);
  let contextWindow;
  let source;
  let confidence;
  if (ov?.contextWindow) {
    contextWindow = ov.contextWindow;
    source = 'manual';
    confidence = 'high';
  } else if (disc?.contextWindow) {
    contextWindow = disc.contextWindow;
    source = 'provider';
    confidence = 'high';
  } else {
    const catalog = catalogContextWindow(id);
    if (catalog) {
      contextWindow = catalog;
      source = 'catalog';
      confidence = 'medium';
    } else {
      contextWindow = local ? DEFAULT_LOCAL_CONTEXT : DEFAULT_CLOUD_CONTEXT;
      source = 'fallback';
      confidence = 'low';
    }
  }
  return {
    providerId: provider,
    modelId: id,
    modelKey: `${provider}::${id}`,
    local: Boolean(local),
    contextWindow,
    maxOutputTokens: ov?.maxOutputTokens || DEFAULT_MAX_OUTPUT,
    maxInputTokens: ov?.maxInputTokens || 0,
    marginRatio: DEFAULT_MARGIN_RATIO,
    source,
    confidence,
    updatedAt: now,
  };
}

export function estimateTokens(text) {
  if (!text) return 0;
  return Math.ceil(String(text).length / 3);
}

export function estimateMessageTokens(message) {
  if (!message || typeof message !== 'object') return 0;
  let chars = 0;
  if (typeof message.content === 'string') chars += message.content.length;
  else if (message.content != null) {
    try { chars += JSON.stringify(message.content).length; } catch { chars += String(message.content).length; }
  }
  if (Array.isArray(message.tool_calls)) chars += JSON.stringify(message.tool_calls).length;
  if (message.name) chars += String(message.name).length;
  return Math.ceil(chars / 3) + 6 + (message.role === 'tool' ? 4 : 0);
}

export function estimateMessagesTokens(messages) {
  if (!Array.isArray(messages)) return 0;
  return messages.reduce((sum, msg) => sum + estimateMessageTokens(msg), 0);
}

export function estimateToolsTokens(tools) {
  if (!Array.isArray(tools) || !tools.length) return 0;
  let chars = 0;
  try { chars = JSON.stringify(tools).length; } catch { chars = String(tools).length; }
  return Math.ceil(chars / 3) + tools.length * 4;
}

function toolPriority(name) {
  const n = String(name || '');
  if (CORE_PAGE_TOOLS.has(n)) return 0;
  if (USERSCRIPT_TOOLS.has(n)) return 1;
  if (SKILL_TOOLS.has(n)) return 2;
  if (MCP_HELPER_TOOLS.has(n)) return 3;
  if (n.startsWith('mcp__')) return 4;
  return 2;
}

function pruneTools(tools, systemTokens, inputBudget) {
  let active = Array.isArray(tools) ? tools.slice() : [];
  const pruned = [];
  let toolsTokens = estimateToolsTokens(active);
  const reserve = Math.min(1024, Math.max(128, Math.floor(inputBudget * 0.25)));
  while (active.length && systemTokens + toolsTokens > inputBudget - reserve) {
    let dropIdx = -1;
    let dropPriority = -1;
    for (let i = 0; i < active.length; i++) {
      const priority = toolPriority(active[i]?.function?.name);
      if (priority > dropPriority) { dropPriority = priority; dropIdx = i; }
    }
    if (dropIdx < 0 || dropPriority <= 0) break;
    pruned.push(active[dropIdx]?.function?.name || '(tool)');
    active.splice(dropIdx, 1);
    toolsTokens = estimateToolsTokens(active);
  }
  return { tools: active, toolsTokens, pruned };
}

function capToolResults(messages, maxChars) {
  return messages.map((msg) => {
    if (msg?.role !== 'tool' || typeof msg.content !== 'string') return msg;
    if (msg.content.length <= maxChars) return msg;
    return { ...msg, content: `${msg.content.slice(0, maxChars)}... [truncado pelo orcamento]` };
  });
}

function buildUnits(messages) {
  const units = [];
  let i = 0;
  while (i < messages.length) {
    const msg = messages[i];
    if (msg?.role === 'assistant' && Array.isArray(msg.tool_calls) && msg.tool_calls.length) {
      const group = [msg];
      let j = i + 1;
      while (j < messages.length && messages[j]?.role === 'tool') { group.push(messages[j]); j++; }
      units.push({ messages: group, tokens: estimateMessagesTokens(group) });
      i = j;
      continue;
    }
    units.push({ messages: [msg], tokens: estimateMessageTokens(msg) });
    i++;
  }
  return units;
}

function buildCompactionNote(omittedUnits, contextWindow, maxChars = 700) {
  if (!omittedUnits.length) return '';
  let messageCount = 0;
  const snippets = [];
  for (const unit of omittedUnits) {
    for (const msg of unit.messages) {
      messageCount++;
      if (snippets.length >= 4) continue;
      if (msg?.role !== 'user' && msg?.role !== 'assistant') continue;
      if (typeof msg.content !== 'string' || !msg.content.trim()) continue;
      const clean = msg.content.replace(/\s+/g, ' ').trim().slice(0, 90);
      if (clean) snippets.push(`- ${msg.role}: ${clean}`);
    }
  }
  let note = `[Contexto compactado: ${messageCount} mensagens antigas omitidas para caber na janela de ${contextWindow} tokens.]`;
  if (snippets.length) note += `\nTrechos antigos:\n${snippets.join('\n')}`;
  if (note.length > maxChars) note = `${note.slice(0, Math.max(20, maxChars - 3)).trimEnd()}...`;
  return note;
}

export function buildContextBudget({
  model,
  systemPrompt = '',
  tools = [],
  history = [],
  budgetScale = 1,
} = {}) {
  const meta = model && model.contextWindow
    ? model
    : resolveModelMeta({ providerId: model?.providerId, modelId: model?.modelId, local: model?.local });
  const contextWindow = clampInt(meta.contextWindow, MIN_CONTEXT_WINDOW, MAX_CONTEXT_WINDOW, DEFAULT_CLOUD_CONTEXT);
  const requestedOutput = clampInt(meta.maxOutputTokens, 64, contextWindow, DEFAULT_MAX_OUTPUT);
  const reserveOutput = Math.min(requestedOutput, Math.max(256, Math.floor(contextWindow * 0.4)));
  const marginTokens = Math.ceil(contextWindow * (Number(meta.marginRatio) || DEFAULT_MARGIN_RATIO));
  const baseInputBudget = Math.max(128, contextWindow - reserveOutput - marginTokens);
  const maxInputTokens = Number(meta.maxInputTokens) > 0 ? Math.trunc(meta.maxInputTokens) : 0;
  const cappedBase = maxInputTokens > 0 ? Math.min(baseInputBudget, maxInputTokens) : baseInputBudget;
  const scale = Math.min(1, Math.max(0.1, Number(budgetScale) || 1));
  const inputBudget = Math.max(128, Math.floor(cappedBase * scale));

  const systemText = String(systemPrompt || '');
  const systemTokens = estimateTokens(systemText);
  const { tools: activeTools, toolsTokens, pruned } = pruneTools(tools, systemTokens, inputBudget);
  const fixedTokens = systemTokens + toolsTokens;

  const PREFIX = PAGE_CONTEXT_PREFIX;
  let latestPageContext = null;
  const normalMessages = [];
  for (const msg of Array.isArray(history) ? history : []) {
    if (msg?.role === 'system' && typeof msg.content === 'string' && msg.content.startsWith(PREFIX)) {
      latestPageContext = msg;
      continue;
    }
    normalMessages.push(msg);
  }

  const toolResultCap = inputBudget <= 12000 ? 1000 : inputBudget <= 32000 ? 2000 : 4000;
  const cappedNormal = capToolResults(normalMessages, toolResultCap);
  const units = buildUnits(cappedNormal);

  let pageContent = latestPageContext?.content || '';
  if (pageContent) {
    const maxPageTokens = Math.max(120, Math.floor(inputBudget * 0.25));
    const maxChars = maxPageTokens * 3;
    if (pageContent.length > maxChars) pageContent = `${pageContent.slice(0, Math.max(20, maxChars - 3)).trimEnd()}...`;
  }
  const pageTokens = pageContent ? estimateMessageTokens({ role: 'system', content: pageContent }) : 0;

  const noteReserve = units.length > 1 ? Math.min(220, Math.floor(inputBudget * 0.08)) : 0;
  const remainingForMessages = Math.max(0, inputBudget - fixedTokens - (pageTokens ? pageTokens + 6 : 0) - noteReserve);
  const keptUnits = [];
  let usedTokens = 0;
  for (let i = units.length - 1; i >= 0; i--) {
    const unit = units[i];
    if (keptUnits.length === 0) {
      keptUnits.unshift(unit);
      usedTokens += unit.tokens;
      continue;
    }
    if (usedTokens + unit.tokens <= remainingForMessages) {
      keptUnits.unshift(unit);
      usedTokens += unit.tokens;
    } else {
      break;
    }
  }
  const keptCount = keptUnits.reduce((sum, unit) => sum + unit.messages.length, 0);
  const omittedUnits = units.slice(0, Math.max(0, units.length - keptUnits.length));
  const omittedMessages = units.reduce((sum, unit) => sum + unit.messages.length, 0) - keptCount;

  let compactionNote = '';
  let noteTokens = 0;
  if (omittedMessages > 0) {
    const availableForNote = Math.max(0, inputBudget - fixedTokens - (pageTokens ? pageTokens + 6 : 0) - usedTokens);
    if (availableForNote >= 24) {
      const maxNoteChars = Math.min(900, Math.max(40, Math.floor((availableForNote - 8) * 3)));
      compactionNote = buildCompactionNote(omittedUnits, contextWindow, maxNoteChars);
      noteTokens = estimateMessageTokens({ role: 'system', content: compactionNote });
      if (noteTokens > availableForNote) { compactionNote = ''; noteTokens = 0; }
    }
  }

  const viewMessages = [];
  if (compactionNote) viewMessages.push({ role: 'system', content: compactionNote });
  if (pageContent) viewMessages.push({ role: 'system', content: pageContent });
  for (const unit of keptUnits) viewMessages.push(...unit.messages);

  const historyTokens = estimateMessagesTokens(viewMessages);
  const estimatedInputTokens = fixedTokens + historyTokens;
  const fits = estimatedInputTokens <= inputBudget;

  const stats = {
    modelKey: meta.modelKey || `${meta.providerId}::${meta.modelId}`,
    providerId: meta.providerId,
    modelId: meta.modelId,
    local: Boolean(meta.local),
    source: meta.source || 'fallback',
    confidence: meta.confidence || 'low',
    contextWindow,
    maxOutputTokens: requestedOutput,
    reserveOutput,
    marginTokens,
    maxInputTokens,
    inputBudget,
    baseInputBudget: cappedBase,
    budgetScale: scale,
    systemTokens,
    toolsTokens,
    fixedTokens,
    pageContextTokens: pageTokens,
    historyTokens,
    estimatedInputTokens,
    utilization: inputBudget > 0 ? Number((estimatedInputTokens / inputBudget).toFixed(4)) : 1,
    fits,
    totalMessages: units.reduce((sum, unit) => sum + unit.messages.length, 0),
    includedMessages: keptCount,
    omittedMessages,
    compactionApplied: Boolean(compactionNote),
    compactionNote,
    toolsTotal: Array.isArray(tools) ? tools.length : 0,
    toolsUsed: activeTools.length,
    toolsPruned: pruned,
    toolResultCap,
  };

  return {
    systemPrompt: systemText,
    messages: viewMessages,
    tools: activeTools,
    stats,
  };
}

export function formatTokenCount(value) {
  const n = Number(value) || 0;
  if (n >= 1000000) return `${(n / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(n);
}
