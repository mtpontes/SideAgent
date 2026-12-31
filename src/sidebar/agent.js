// Loop de tool calls do agente. Modulo puro: nao toca DOM nem chrome APIs —
// recebe provider, historico e um executor de tools, e reporta via hooks.
import { SYSTEM_PROMPT, TOOLS } from '../core/tools.js';
import { buildContextBudget } from '../core/model-context.js';
import { LIMITS } from '../shared/constants.js';
import { providerErrorMessage } from '../core/provider-errors.js';
import { isExtendedToolName } from '../core/tool-capability.js';
import { validateScriptSafety } from '../core/script-validator.js';
import { CACHEABLE_TOOLS, MUTATING_TOOLS } from '../core/tool-cache.js';
import { estimateCost } from '../core/token-pricing.js';
import { summarizeToolResult } from '../core/activity.js';

const HIGH_RISK_TOOLS = new Set([
  'execute_script',
  'click',
  'create_script',
  'update_script',
  'delete_script',
  'toggle_script',
  'apply_update',
  'create_skill',
  'update_skill',
  'delete_skill',
  'toggle_skill',
  'select_option',
  'undo_last_action',
]);

// Scripts guardados que podem ser criados/atualizados sem confirmacao quando liberado.
const AUTO_SAVE_SCRIPT_TOOLS = new Set(['create_script', 'update_script', 'apply_update']);

function parseToolArgs(toolCall) {
  let args = toolCall?.function?.arguments;
  if (typeof args === 'string') {
    try { args = JSON.parse(args); } catch { args = null; }
  }
  return args || {};
}

export function isHighRiskToolCall(toolCall, permissions = {}) {
  const name = toolCall?.function?.name;
  if (name === 'execute_script') {
    // Modo seguro: codigo sensivel sempre pede confirmacao, mesmo com auto-execute.
    if (permissions.safeMode && validateScriptSafety(parseToolArgs(toolCall).code).sensitive) return true;
    if (permissions.allowAutoExecute) return false;
  }
  if (AUTO_SAVE_SCRIPT_TOOLS.has(name) && permissions.allowAutoSaveScripts) return false;
  if (HIGH_RISK_TOOLS.has(name)) return true;
  if (name === 'type') {
    let args = toolCall.function.arguments;
    if (typeof args === 'string') {
      try { args = JSON.parse(args); } catch { args = null; }
    }
    return Boolean(args?.submit);
  }
  if (name === 'press_key') {
    let args = toolCall.function.arguments;
    if (typeof args === 'string') {
      try { args = JSON.parse(args); } catch { args = null; }
    }
    const key = String(args?.key || '').toLowerCase();
    return key === 'enter' || key === 'numpadenter';
  }
  return false;
}

export async function runAgentLoop({
  provider,
  model,
  history,
  executeTool,
  isCancelled,
  confirmAction,
  permissions = {},
  tools = null,
  systemPrompt = null,
  toolPolicy = null,
  contextEnabled = false,
  contextMeta = null,
  toolCache = null,
  toolCacheTabId = null,
  hooks = {},
}) {
  const {
    onToolCall = () => {},
    onAssistant = () => {},
    onError = () => {},
    onStatus = () => {},
    onToolCalls = () => {},
    onProviderError = () => {},
    onContextBudget = () => {},
    onContextRetry = () => {},
    onTurnStats = () => {},
    onThinking = () => {},
    onToolResult = () => {},
    onIteration = () => {},
  } = hooks;

  const cacheTabId = () => (typeof toolCacheTabId === 'function' ? toolCacheTabId() : toolCacheTabId);
  const contextRetryScales = [1, 0.75, 0.5];
  let contextRetryIndex = 0;
  let iteration = 0;
  let lastIterationEmitted = 0;
  // Fase 13.2: tokens/custo acumulados do turno (usage do provider; sem usage,
  // entrada estimada pelo orcamento de contexto quando ligado).
  const turnStats = { input: 0, output: 0, total: 0, calls: 0, priced: true, estimated: false, cost: 0 };
  let lastBudgetStats = null;
  const emitTurnStats = () => {
    if (!turnStats.calls) return;
    try { onTurnStats({ providerId: provider?.id || '', model, ...turnStats, cost: turnStats.priced ? turnStats.cost : null }); } catch { /* ignore */ }
  };
  // ponytail: guard contra loop — se o modelo repetir as mesmas tool calls, ele travou
  let prevToolSig = '';

  while (true) {
    if (isCancelled()) {
      onError('Interrompido pelo usuario.');
      break;
    }
    if (iteration >= LIMITS.MAX_ITERATIONS) {
      onError('Limite de 50 iteracoes atingido. O modelo pode estar em loop — reformule o pedido.');
      break;
    }
    iteration++;
    onStatus(`Pensando... (iteracao ${iteration})`);
    // retry de contexto reusa o mesmo numero: nao duplicar a entrada no card
    if (iteration !== lastIterationEmitted) {
      lastIterationEmitted = iteration;
      try { onIteration(iteration); } catch { /* ignore */ }
    }

    try {
      const baseSystemPrompt = systemPrompt || SYSTEM_PROMPT;
      let messages = [
        { role: 'system', content: baseSystemPrompt },
        ...history,
      ];
      let requestTools = tools;
      if (contextEnabled && contextMeta) {
        const scale = contextRetryScales[contextRetryIndex] ?? 1;
        const built = buildContextBudget({
          model: contextMeta,
          systemPrompt: baseSystemPrompt,
          tools: tools || TOOLS,
          history,
          budgetScale: scale,
        });
        messages = [{ role: 'system', content: built.systemPrompt }, ...built.messages];
        requestTools = built.tools;
        lastBudgetStats = built.stats;
        try { onContextBudget(built.stats); } catch { /* ignore */ }
      } else {
        lastBudgetStats = null;
      }

      const msg = await provider.chat(messages, model, requestTools ? { tools: requestTools } : {});
      contextRetryIndex = 0;
      // Fase 13.3: thinking e transiente (display); permanece no historico em
      // memoria para a ida e volta Anthropic, mas sanitizeHistory o remove do salvo.
      if (msg.thinking) { try { onThinking(msg.thinking); } catch { /* ignore */ } }
      // Fase 13.2: acumula usage e nao persiste o campo no historico salvo.
      if (msg.usage) {
        const priced = estimateCost(provider?.id, model, msg.usage);
        if (priced) {
          turnStats.calls++;
          turnStats.input += priced.input;
          turnStats.output += priced.output;
          turnStats.total += priced.total;
          if (priced.priced) turnStats.cost += priced.cost; else turnStats.priced = false;
        }
        delete msg.usage;
      } else if (lastBudgetStats?.estimatedInputTokens) {
        turnStats.calls++;
        turnStats.input += lastBudgetStats.estimatedInputTokens;
        turnStats.total += lastBudgetStats.estimatedInputTokens;
        turnStats.estimated = true;
        turnStats.priced = false;
      }
      history.push(msg);

      if (msg.tool_calls && msg.tool_calls.length > 0) {
        onToolCalls(msg.tool_calls);
        // ponytail: mesmo batch de tool calls duas vezes seguidas = modelo em loop
        const sig = JSON.stringify(msg.tool_calls.map(tc => [tc.function.name, tc.function.arguments]));
        if (sig === prevToolSig) {
          onError('O modelo repetiu as mesmas acoes — travou em loop. Tente reformular o pedido sendo mais especifico.');
          break;
        }
        prevToolSig = sig;

        let cancelledByUser = false;
        for (let i = 0; i < msg.tool_calls.length; i++) {
          const tc = msg.tool_calls[i];
          const { name, arguments: args } = tc.function;
          const parsedArgs = typeof args === 'string' ? JSON.parse(args) : (args || {});
          onToolCall(`> ${name}(${JSON.stringify(parsedArgs)})`);

          let decision = null;
          if (toolPolicy) {
            try { decision = await toolPolicy(tc, parsedArgs); } catch { decision = null; }
          }
          if (!decision) decision = isHighRiskToolCall(tc, permissions) ? 'ask' : 'allow';
          if (decision === 'deny') {
            history.push({
              role: 'tool',
              tool_call_id: tc.id,
              content: JSON.stringify({ success: false, error: 'Acao bloqueada pela politica de ferramentas' }),
            });
            try { onToolResult({ name, args: parsedArgs, summary: 'bloqueado pela politica', success: false, status: 'blocked', durationMs: 0 }); } catch { /* ignore */ }
            continue;
          }
          let confirmed = false;
          if (decision === 'ask' && confirmAction) {
            const approved = await confirmAction(tc, parsedArgs);
            if (!approved) {
              try { onToolResult({ name, args: parsedArgs, summary: 'cancelado pelo usuario', success: false, status: 'cancelled', durationMs: 0 }); } catch { /* ignore */ }
              // fecha os tool_calls pendentes com erro para manter o historico valido
              for (let j = i; j < msg.tool_calls.length; j++) {
                history.push({
                  role: 'tool',
                  tool_call_id: msg.tool_calls[j].id,
                  content: JSON.stringify({ success: false, error: 'Acao cancelada pelo usuario' }),
                });
              }
              onError('Acao cancelada pelo usuario.');
              cancelledByUser = true;
              break;
            }
            confirmed = true;
          }

          let result;
          const startedAt = Date.now();
          if (toolCache && CACHEABLE_TOOLS.has(name)) {
            const cached = toolCache.get(tc, cacheTabId());
            if (cached !== undefined && cached && typeof cached === 'object' && !Array.isArray(cached)) {
              result = { ...cached, cached: true };
            } else {
              result = await executeTool(tc);
              // ponytail: erro nao e cacheado -- resultado so entra se for objeto
              // sem campo de erro (muitas tools retornam payload puro).
              if (result && typeof result === 'object' && !Array.isArray(result) && !('error' in result)) {
                toolCache.set(tc, cacheTabId(), result);
              }
            }
          } else {
            result = await executeTool(tc);
          }
          if (toolCache && MUTATING_TOOLS.has(name)) toolCache.invalidateTab(cacheTabId());
          // Fase 13.3: trilha de atividade (resumo apenas, sem payload bruto)
          try {
            const ok = !(result?.success === false || result?.error);
            onToolResult({
              name,
              args: parsedArgs,
              summary: summarizeToolResult(name, result),
              success: ok,
              status: ok ? (confirmed ? 'confirmed' : 'ok') : 'erro',
              durationMs: Date.now() - startedAt,
            });
          } catch { /* ignore */ }

          if (result?.screenshot) {
            history.push({
              role: 'tool',
              tool_call_id: tc.id,
              content: 'Screenshot capturado. A pagina foi visualizada.',
            });
          } else {
            // ponytail: trunca resultados grandes — get_page_context em paginas
            // complexas pode ter 50k+ tokens, explodindo o contexto do modelo
            const content = JSON.stringify(result);
            const limit = name === 'get_script' || name === 'get_script_logs' || name === 'get_script_diff' || name === 'get_selected_elements' || isExtendedToolName(name)
              ? LIMITS.MAX_SCRIPT_RESULT_CHARS + 2000
              : LIMITS.MAX_TOOL_RESULT_CHARS;
            const truncated = content.length > limit
              ? content.slice(0, limit) + '... [truncado]'
              : content;
            history.push({
              role: 'tool',
              tool_call_id: tc.id,
              content: truncated,
            });
          }
        }
        if (cancelledByUser) break;
        // Continua o loop para o modelo processar os resultados
        continue;
      }

      // Sem tool calls — resposta final
      prevToolSig = '';
      emitTurnStats();
      onAssistant(msg.content || '');
      break;
    } catch (e) {
      if (contextEnabled && contextMeta && e?.code === 'CONTEXT_LENGTH_EXCEEDED' && contextRetryIndex < contextRetryScales.length - 1) {
        contextRetryIndex++;
        const nextScale = contextRetryScales[contextRetryIndex];
        try { onContextRetry({ scale: nextScale, error: e }); } catch { /* ignore */ }
        onStatus(`Contexto excedido; reduzindo orcamento (${Math.round(nextScale * 100)}%)...`);
        iteration = Math.max(0, iteration - 1);
        continue;
      }
      try { onProviderError(e); } catch { /* ignore */ }
      if (e?.code === 'TOOLS_UNSUPPORTED') {
        onError(providerErrorMessage(e));
      } else if (e.message?.includes('fetch') || e.message?.includes('Failed')) {
        onError(`Erro de conexao com ${provider.id}. Verifique se o servidor esta rodando.`);
      } else {
        onError(`Erro: ${providerErrorMessage(e)}`);
      }
      emitTurnStats();
      break;
    }
  }
}
