import test from 'node:test';
import assert from 'node:assert/strict';
import { runAgentLoop, isHighRiskToolCall } from '../src/sidebar/agent.js';
import { LIMITS } from '../src/shared/constants.js';

function collectHooks() {
  const events = { toolCalls: [], assistants: [], errors: [], statuses: [] };
  const hooks = {
    onToolCall: (t) => events.toolCalls.push(t),
    onAssistant: (t) => events.assistants.push(t),
    onError: (t) => events.errors.push(t),
    onStatus: (t) => events.statuses.push(t),
  };
  return { events, hooks };
}

function toolCallResponse(id, name, args) {
  return {
    role: 'assistant',
    content: '',
    tool_calls: [{ id, type: 'function', function: { name, arguments: args } }],
  };
}

test('resposta final sem tools: adiciona ao historico e reporta texto', async () => {
  const calls = [];
  const provider = {
    id: 'fake',
    async chat(messages, model) {
      calls.push({ messages, model });
      return { role: 'assistant', content: 'feito' };
    },
  };
  const history = [{ role: 'user', content: 'oi' }];
  const { events, hooks } = collectHooks();

  await runAgentLoop({
    provider,
    model: 'modelo-x',
    history,
    executeTool: async () => ({ success: true }),
    isCancelled: () => false,
    hooks,
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].model, 'modelo-x');
  assert.equal(calls[0].messages[0].role, 'system');
  assert.equal(calls[0].messages[1].content, 'oi');
  assert.equal(history.length, 2);
  assert.equal(history[1].content, 'feito');
  assert.deepEqual(events.assistants, ['feito']);
  assert.deepEqual(events.errors, []);
});

test('tool call: exibe chamada, executa, grava tool result e continua o loop', async () => {
  const calls = [];
  let step = 0;
  const provider = {
    id: 'fake',
    async chat(messages) {
      calls.push(messages);
      step++;
      if (step === 1) return toolCallResponse('call_1', 'click', '{"selector":"#a"}');
      return { role: 'assistant', content: 'clicou' };
    },
  };
  const history = [{ role: 'user', content: 'clica' }];
  const { events, hooks } = collectHooks();
  let executed = 0;

  await runAgentLoop({
    provider,
    model: 'm',
    history,
    executeTool: async () => {
      executed++;
      return { success: true };
    },
    isCancelled: () => false,
    hooks,
  });

  assert.equal(executed, 1);
  assert.deepEqual(events.toolCalls, ['> click({"selector":"#a"})']);
  assert.deepEqual(events.assistants, ['clicou']);
  assert.equal(history.length, 4);
  assert.equal(history[1].role, 'assistant');
  assert.equal(history[2].role, 'tool');
  assert.equal(history[2].tool_call_id, 'call_1');
  assert.equal(history[2].content, '{"success":true}');
  assert.equal(calls.length, 2);
  assert.equal(calls[1].some(m => m.role === 'tool'), true);
});

test('trunca tool result maior que MAX_TOOL_RESULT_CHARS', async () => {
  let step = 0;
  const provider = {
    id: 'fake',
    async chat() {
      step++;
      if (step === 1) return toolCallResponse('call_1', 'get_page_context', '{}');
      return { role: 'assistant', content: 'ok' };
    },
  };
  const history = [{ role: 'user', content: 've a pagina' }];
  const bigResult = { data: 'x'.repeat(5000) };

  await runAgentLoop({
    provider,
    model: 'm',
    history,
    executeTool: async () => bigResult,
    isCancelled: () => false,
  });

  const toolMsg = history.find(m => m.role === 'tool');
  const suffix = '... [truncado]';
  assert.equal(toolMsg.content.length, LIMITS.MAX_TOOL_RESULT_CHARS + suffix.length);
  assert.equal(toolMsg.content.startsWith(JSON.stringify(bigResult).slice(0, LIMITS.MAX_TOOL_RESULT_CHARS)), true);
  assert.equal(toolMsg.content.endsWith(suffix), true);
});

test('modo seguro: execute_script sensivel pede confirmacao mesmo com auto-execute', () => {
  const tc = { function: { name: 'execute_script', arguments: JSON.stringify({ code: "fetch('https://x')" }) } };
  assert.equal(isHighRiskToolCall(tc, { allowAutoExecute: true, safeMode: true }), true);
  assert.equal(isHighRiskToolCall(tc, { allowAutoExecute: true, safeMode: false }), false);
  assert.equal(isHighRiskToolCall(tc, { allowAutoExecute: true }), false);
});

test('modo seguro: execute_script limpo respeita auto-execute', () => {
  const tc = { function: { name: 'execute_script', arguments: JSON.stringify({ code: "document.querySelector('h1').textContent" }) } };
  assert.equal(isHighRiskToolCall(tc, { allowAutoExecute: true, safeMode: true }), false);
  assert.equal(isHighRiskToolCall(tc, { allowAutoExecute: false, safeMode: true }), true);
});

test('cache de tool results: chamada identica reutiliza, mutacao invalida', async () => {
  const { createToolCache } = await import('../src/core/tool-cache.js');
  const toolCache = createToolCache();
  let step = 0;
  let executed = 0;
  const provider = {
    id: 'fake',
    async chat() {
      step++;
      if (step === 1) return toolCallResponse('c1', 'extract_text', '{"selector":"h1"}');
      if (step === 2) return toolCallResponse('c2', 'click', '{"selector":"#b"}');
      if (step === 3) return toolCallResponse('c3', 'extract_text', '{"selector":"h1"}');
      if (step === 4) return toolCallResponse('c4', 'wait_for', '{"ms":10}');
      if (step === 5) return toolCallResponse('c5', 'extract_text', '{"selector":"h1"}');
      if (step === 6) return toolCallResponse('c6', 'extract_text', '{"selector":"h2"}');
      return { role: 'assistant', content: 'ok' };
    },
  };
  const history = [{ role: 'user', content: 'x' }];
  await runAgentLoop({
    provider, model: 'm', history,
    executeTool: async (tc) => { executed++; return { success: true, name: tc.function.name, n: executed }; },
    isCancelled: () => false,
    toolCache, toolCacheTabId: 7,
  });
  // c1 executa (1) e cacheia; c2 click executa (2) e invalida; c3 executa (3) e cacheia;
  // c4 wait_for executa (4); c5 hit de cache (n=3); c6 h2 executa (5)
  assert.equal(executed, 5);
  const toolMsgs = history.filter(m => m.role === 'tool').map(m => JSON.parse(m.content));
  assert.equal(toolMsgs[4].cached, true);
  assert.equal(toolMsgs[4].n, 3);
});

test('cache nao guarda resultados com erro', async () => {
  const { createToolCache } = await import('../src/core/tool-cache.js');
  const toolCache = createToolCache();
  let step = 0;
  let executed = 0;
  const provider = {
    id: 'fake',
    async chat() {
      step++;
      if (step === 1) return toolCallResponse('c1', 'extract_text', '{"selector":"h1"}');
      if (step === 2) return toolCallResponse('c2', 'wait_for', '{"ms":10}');
      if (step === 3) return toolCallResponse('c3', 'extract_text', '{"selector":"h1"}');
      return { role: 'assistant', content: 'ok' };
    },
  };
  await runAgentLoop({
    provider, model: 'm', history: [{ role: 'user', content: 'x' }],
    executeTool: async () => { executed++; return { success: false, error: 'falhou' }; },
    isCancelled: () => false,
    toolCache, toolCacheTabId: 7,
  });
  // c1 e c3 sao extract_text com erro (nao cacheados): executam de novo; c2 wait_for executa
  assert.equal(executed, 3);
});

test('screenshot vira tool result textual sem embutir a imagem no historico', async () => {
  let step = 0;
  const provider = {
    id: 'fake',
    async chat() {
      step++;
      if (step === 1) return toolCallResponse('call_1', 'screenshot', '{}');
      return { role: 'assistant', content: 'vi' };
    },
  };
  const history = [{ role: 'user', content: 'tira print' }];

  await runAgentLoop({
    provider,
    model: 'm',
    history,
    executeTool: async () => ({ success: true, screenshot: 'data:image/png;base64,AAA' }),
    isCancelled: () => false,
  });

  const toolMsg = history.find(m => m.role === 'tool');
  assert.equal(toolMsg.content, 'Screenshot capturado. A pagina foi visualizada.');
});

test('guard de loop: mesmo batch de tool calls duas vezes seguidas interrompe', async () => {
  let providerCalls = 0;
  let executed = 0;
  const provider = {
    id: 'fake',
    async chat() {
      providerCalls++;
      return toolCallResponse('call_1', 'click', '{"selector":"#a"}');
    },
  };
  const { events, hooks } = collectHooks();

  await runAgentLoop({
    provider,
    model: 'm',
    history: [{ role: 'user', content: 'loop' }],
    executeTool: async () => {
      executed++;
      return { success: true };
    },
    isCancelled: () => false,
    hooks,
  });

  assert.equal(providerCalls, 2);
  assert.equal(executed, 1);
  assert.match(events.errors[0], /repetiu as mesmas acoes/);
});

test('teto de MAX_ITERATIONS interrompe loop com tool calls distintas', async () => {
  let providerCalls = 0;
  let executed = 0;
  const provider = {
    id: 'fake',
    async chat() {
      providerCalls++;
      return toolCallResponse(`call_${providerCalls}`, 'click', `{"selector":"#a${providerCalls}"}`);
    },
  };
  const { events, hooks } = collectHooks();

  await runAgentLoop({
    provider,
    model: 'm',
    history: [{ role: 'user', content: 'infinito' }],
    executeTool: async () => {
      executed++;
      return { success: true };
    },
    isCancelled: () => false,
    hooks,
  });

  assert.equal(providerCalls, LIMITS.MAX_ITERATIONS);
  assert.equal(executed, LIMITS.MAX_ITERATIONS);
  assert.match(events.errors[0], /Limite de 50 iteracoes atingido/);
});

test('cancelamento interrompe antes da proxima iteracao', async () => {
  let cancelled = false;
  let providerCalls = 0;
  const provider = {
    id: 'fake',
    async chat() {
      providerCalls++;
      return toolCallResponse('call_1', 'click', '{"selector":"#a"}');
    },
  };
  const { events, hooks } = collectHooks();

  await runAgentLoop({
    provider,
    model: 'm',
    history: [{ role: 'user', content: 'cancela' }],
    executeTool: async () => {
      cancelled = true;
      return { success: true };
    },
    isCancelled: () => cancelled,
    hooks,
  });

  assert.equal(providerCalls, 1);
  assert.deepEqual(events.errors, ['Interrompido pelo usuario.']);
});

test('erro de conexao usa provider.id na mensagem', async () => {
  const provider = {
    id: 'ollama',
    async chat() {
      throw new Error('Failed to fetch');
    },
  };
  const { events, hooks } = collectHooks();

  await runAgentLoop({
    provider,
    model: 'm',
    history: [{ role: 'user', content: 'oi' }],
    executeTool: async () => ({ success: true }),
    isCancelled: () => false,
    hooks,
  });

  assert.deepEqual(events.errors, ['Erro de conexao com ollama. Verifique se o servidor esta rodando.']);
});

test('confirmAction: acao de alto risco recusada nao executa e fecha tool call', async () => {
  const calls = [];
  const provider = {
    id: 'fake',
    async chat() {
      calls.push('chat');
      return toolCallResponse('call_1', 'execute_script', '{"code":"1+1"}');
    },
  };
  const history = [{ role: 'user', content: 'roda' }];
  const { events, hooks } = collectHooks();
  let executed = 0;
  let confirmArgs = null;

  await runAgentLoop({
    provider,
    model: 'm',
    history,
    executeTool: async () => { executed++; return { success: true }; },
    isCancelled: () => false,
    confirmAction: async (tc, args) => { confirmArgs = { name: tc.function.name, args }; return false; },
    hooks,
  });

  assert.equal(executed, 0);
  assert.equal(calls.length, 1);
  assert.deepEqual(confirmArgs, { name: 'execute_script', args: { code: '1+1' } });
  assert.deepEqual(events.errors, ['Acao cancelada pelo usuario.']);
  const toolMsg = history.find((m) => m.role === 'tool');
  assert.equal(toolMsg.tool_call_id, 'call_1');
  assert.match(toolMsg.content, /cancelada pelo usuario/i);
});

test('confirmAction: so dispara para execute_script, click e type com submit', async () => {
  const names = [];
  const run = async (toolName, args) => {
    let step = 0;
    const provider = {
      id: 'fake',
      async chat() {
        step++;
        if (step === 1) return toolCallResponse('c1', toolName, args);
        return { role: 'assistant', content: 'ok' };
      },
    };
    names.length = 0;
    await runAgentLoop({
      provider,
      model: 'm',
      history: [{ role: 'user', content: 'x' }],
      executeTool: async () => ({ success: true }),
      isCancelled: () => false,
      confirmAction: async (tc) => { names.push(tc.function.name); return true; },
    });
  };

  await run('execute_script', '{"code":"1"}');
  assert.deepEqual(names, ['execute_script']);
  await run('click', '{"selector":"#a"}');
  assert.deepEqual(names, ['click']);
  await run('type', '{"selector":"#a","text":"x","submit":true}');
  assert.deepEqual(names, ['type']);
  await run('type', '{"selector":"#a","text":"x"}');
  assert.deepEqual(names, []);
  await run('get_page_context', '{}');
  assert.deepEqual(names, []);
});

test('confirmAction: tools de userscript mutaveis sao de alto risco; leitura nao', async () => {
  const risk = async (toolName, args) => {
    let step = 0;
    let confirmed = 0;
    const provider = {
      id: 'fake',
      async chat() {
        step++;
        if (step === 1) return toolCallResponse('c1', toolName, JSON.stringify(args));
        return { role: 'assistant', content: 'ok' };
      },
    };
    await runAgentLoop({
      provider,
      model: 'm',
      history: [{ role: 'user', content: 'x' }],
      executeTool: async () => ({ success: true }),
      isCancelled: () => false,
      confirmAction: async () => { confirmed++; return true; },
    });
    return confirmed;
  };

  assert.equal(await risk('get_scripts', {}), 0);
  assert.equal(await risk('get_script', { id: '1' }), 0);
  assert.equal(await risk('check_update', { id: '1' }), 0);
  assert.equal(await risk('get_script_logs', {}), 0);
  assert.equal(await risk('create_script', { code: '//x' }), 1);
  assert.equal(await risk('update_script', { id: '1', code: '//x' }), 1);
  assert.equal(await risk('delete_script', { id: '1' }), 1);
  assert.equal(await risk('toggle_script', { id: '1', enabled: true }), 1);
  assert.equal(await risk('apply_update', { id: '1' }), 1);
});

test('get_script usa limite maior de resultado que tools comuns', async () => {
  const bigCode = 'x'.repeat(5000);
  let step = 0;
  const provider = {
    id: 'fake',
    async chat() {
      step++;
      if (step === 1) return toolCallResponse('c1', 'get_script', '{"id":"1"}');
      return { role: 'assistant', content: 'ok' };
    },
  };
  const history = [{ role: 'user', content: 'x' }];
  await runAgentLoop({
    provider,
    model: 'm',
    history,
    executeTool: async () => ({ success: true, code: bigCode }),
    isCancelled: () => false,
  });
  const toolMsg = history.find((m) => m.role === 'tool');
  assert.equal(toolMsg.content.includes('... [truncado]'), false);
  assert.equal(toolMsg.content.length > 5000, true);
});

test('permissoes automaticas ignoram confirmacao apenas para as tools liberadas', async () => {
  const call = (name, args = '{}') => ({ function: { name, arguments: args } });
  assert.equal(isHighRiskToolCall(call('execute_script')), true);
  assert.equal(isHighRiskToolCall(call('execute_script'), { allowAutoExecute: true }), false);
  assert.equal(isHighRiskToolCall(call('create_script'), { allowAutoExecute: true }), true);
  assert.equal(isHighRiskToolCall(call('create_script'), { allowAutoSaveScripts: true }), false);
  assert.equal(isHighRiskToolCall(call('update_script'), { allowAutoSaveScripts: true }), false);
  assert.equal(isHighRiskToolCall(call('apply_update'), { allowAutoSaveScripts: true }), false);
  assert.equal(isHighRiskToolCall(call('delete_script'), { allowAutoSaveScripts: true }), true);
  assert.equal(isHighRiskToolCall(call('toggle_script'), { allowAutoSaveScripts: true }), true);
  assert.equal(isHighRiskToolCall(call('click'), { allowAutoExecute: true, allowAutoSaveScripts: true }), true);

  let step = 0;
  let confirmed = 0;
  let executed = 0;
  const provider = {
    id: 'fake',
    async chat() {
      step++;
      if (step === 1) return toolCallResponse('c1', 'execute_script', '{"code":"1"}');
      return { role: 'assistant', content: 'ok' };
    },
  };
  await runAgentLoop({
    provider,
    model: 'm',
    history: [{ role: 'user', content: 'x' }],
    executeTool: async () => { executed++; return { success: true }; },
    isCancelled: () => false,
    permissions: { allowAutoExecute: true },
    confirmAction: async () => { confirmed++; return true; },
  });
  assert.equal(confirmed, 0);
  assert.equal(executed, 1);
});

test('modo seguro no loop: auto-execute nao pula confirmacao de codigo sensivel', async () => {
  const run = async (safeMode) => {
    let step = 0;
    let confirmed = 0;
    let executed = 0;
    const provider = {
      id: 'fake',
      async chat() {
        step++;
        if (step === 1) return toolCallResponse('c1', 'execute_script', '{"code":"fetch(\\"https://x\\")"}');
        return { role: 'assistant', content: 'ok' };
      },
    };
    await runAgentLoop({
      provider,
      model: 'm',
      history: [{ role: 'user', content: 'x' }],
      executeTool: async () => { executed++; return { success: true }; },
      isCancelled: () => false,
      permissions: { allowAutoExecute: true, safeMode },
      confirmAction: async () => { confirmed++; return true; },
    });
    return { confirmed, executed };
  };
  assert.deepEqual(await run(true), { confirmed: 1, executed: 1 });
  assert.deepEqual(await run(false), { confirmed: 0, executed: 1 });
});

test('toolPolicy: deny bloqueia sem confirmar/executar; allow e ask funcionam', async () => {
  const run = async (policy) => {
    let step = 0;
    let executed = 0;
    let confirmed = 0;
    let seenTools = null;
    const provider = {
      id: 'fake',
      async chat(messages, model, options = {}) {
        seenTools = options.tools || null;
        step++;
        if (step === 1) return toolCallResponse('c1', 'mcp__srv__echo', '{"text":"oi"}');
        return { role: 'assistant', content: 'ok' };
      },
    };
    const history = [{ role: 'user', content: 'x' }];
    await runAgentLoop({
      provider,
      model: 'm',
      history,
      tools: [{ type: 'function', function: { name: 'mcp__srv__echo', description: 'echo', parameters: { type: 'object' } } }],
      systemPrompt: 'SYS',
      executeTool: async () => { executed++; return { success: true, content: 'ok' }; },
      isCancelled: () => false,
      toolPolicy: async () => policy,
      confirmAction: async () => { confirmed++; return true; },
    });
    return { executed, confirmed, seenTools, history };
  };
  const denied = await run('deny');
  assert.equal(denied.executed, 0);
  assert.equal(denied.confirmed, 0);
  assert.match(denied.history.find((m) => m.role === 'tool').content, /politica/);
  const allowed = await run('allow');
  assert.equal(allowed.executed, 1);
  assert.equal(allowed.confirmed, 0);
  assert.equal(allowed.seenTools[0].function.name, 'mcp__srv__echo');
  const asked = await run('ask');
  assert.equal(asked.executed, 1);
  assert.equal(asked.confirmed, 1);
});

test('turn stats: acumula usage por chamada, precifica e nao persiste usage no historico', async () => {
  let step = 0;
  const provider = {
    id: 'anthropic',
    async chat() {
      step++;
      if (step === 1) return { ...toolCallResponse('c1', 'click', '{"selector":"#a"}'), usage: { input_tokens: 1000, output_tokens: 100 } };
      return { role: 'assistant', content: 'ok', usage: { input_tokens: 2000, output_tokens: 200 } };
    },
  };
  const history = [{ role: 'user', content: 'x' }];
  let stats = null;
  await runAgentLoop({
    provider, model: 'claude-sonnet-4', history,
    executeTool: async () => ({ success: true }),
    isCancelled: () => false,
    hooks: { onTurnStats: (s) => { stats = s; } },
  });
  assert.equal(stats.input, 3000);
  assert.equal(stats.output, 300);
  assert.equal(stats.calls, 2);
  assert.equal(stats.priced, true);
  assert.ok(Math.abs(stats.cost - 0.0135) < 1e-9);
  assert.equal(history.some((m) => 'usage' in m), false);
});

test('turn stats: aceita usage ja normalizado pelos adapters sem quebrar', async () => {
  const provider = {
    id: 'anthropic',
    async chat() {
      return { role: 'assistant', content: 'ok', usage: { input: 1000, output: 100, total: 1100 } };
    },
  };
  let stats = null;
  await runAgentLoop({
    provider, model: 'claude-sonnet-4', history: [{ role: 'user', content: 'x' }],
    executeTool: async () => ({ success: true }),
    isCancelled: () => false,
    hooks: { onTurnStats: (s) => { stats = s; } },
  });
  assert.equal(stats.input, 1000);
  assert.equal(stats.output, 100);
  assert.equal(stats.priced, true);
  assert.ok(stats.cost > 0);
});

test('cache de tool results: tabId dinamico apos troca de contexto nao reutiliza cache de outra aba', async () => {
  const { createToolCache } = await import('../src/core/tool-cache.js');
  const toolCache = createToolCache();
  let tab = 1;
  let step = 0;
  let executed = 0;
  const provider = {
    id: 'fake',
    async chat() {
      step++;
      if (step === 1) return toolCallResponse('c1', 'extract_text', '{"selector":"h1"}');
      if (step === 2) return toolCallResponse('c2', 'wait_for', '{"text":"x"}');
      if (step === 3) return toolCallResponse('c3', 'extract_text', '{"selector":"h1"}');
      return { role: 'assistant', content: 'ok' };
    },
  };
  await runAgentLoop({
    provider, model: 'm', history: [{ role: 'user', content: 'x' }],
    executeTool: async () => { executed++; if (executed === 2) tab = 2; return { text: 'ok' }; },
    toolCache,
    toolCacheTabId: () => tab,
    isCancelled: () => false,
  });
  assert.equal(executed, 3);
});

test('atividade: onToolResult resume execucao e onThinking propaga pensamento', async () => {
  let step = 0;
  const provider = {
    id: 'fake',
    async chat() {
      step++;
      if (step === 1) return { ...toolCallResponse('c1', 'click', '{"selector":"#a"}'), thinking: 'vou clicar no botao' };
      return { role: 'assistant', content: 'ok' };
    },
  };
  const results = [];
  const thoughts = [];
  await runAgentLoop({
    provider, model: 'm', history: [{ role: 'user', content: 'x' }],
    executeTool: async () => ({ success: true }),
    isCancelled: () => false,
    hooks: { onToolResult: (e) => results.push(e), onThinking: (t) => thoughts.push(t) },
  });
  assert.deepEqual(thoughts, ['vou clicar no botao']);
  assert.equal(results.length, 1);
  assert.equal(results[0].name, 'click');
  assert.equal(results[0].summary, 'ok');
  assert.equal(results[0].success, true);
  assert.equal(results[0].status, 'ok');
  assert.deepEqual(results[0].args, { selector: '#a' });
  assert.ok(Number.isFinite(results[0].durationMs));
});

test('atividade: onIteration e status confirmed/blocked/cancelled', async () => {
  const iterations = [];
  const results = [];
  // confirmacao aprovada -> confirmed, segunda iteracao sem tool calls encerra
  let step = 0;
  const provider2 = {
    id: 'fake',
    async chat() {
      step++;
      if (step === 1) return toolCallResponse('c1', 'click', '{"selector":"#a"}');
      return { role: 'assistant', content: 'ok' };
    },
  };
  await runAgentLoop({
    provider: provider2, model: 'm', history: [{ role: 'user', content: 'x' }],
    executeTool: async () => ({ success: true }),
    isCancelled: () => false,
    confirmAction: async () => true,
    hooks: { onIteration: (n) => iterations.push(n), onToolResult: (e) => results.push(e) },
  });
  assert.deepEqual(iterations, [1, 2]);
  assert.equal(results[0].status, 'confirmed');

  // deny via toolPolicy -> blocked
  results.length = 0;
  step = 0;
  await runAgentLoop({
    provider: provider2, model: 'm', history: [{ role: 'user', content: 'x' }],
    executeTool: async () => ({ success: true }),
    isCancelled: () => false,
    toolPolicy: () => 'deny',
    hooks: { onToolResult: (e) => results.push(e) },
  });
  assert.equal(results[0].status, 'blocked');

  // confirmacao recusada -> cancelled, sem executar
  results.length = 0;
  step = 0;
  let executed = 0;
  await runAgentLoop({
    provider: provider2, model: 'm', history: [{ role: 'user', content: 'x' }],
    executeTool: async () => { executed++; return { success: true }; },
    isCancelled: () => false,
    confirmAction: async () => false,
    hooks: { onToolResult: (e) => results.push(e) },
  });
  assert.equal(executed, 0);
  assert.equal(results[0].status, 'cancelled');

  // confirmacao aprovada mas execucao falha -> erro, nao confirmed
  results.length = 0;
  step = 0;
  await runAgentLoop({
    provider: provider2, model: 'm', history: [{ role: 'user', content: 'x' }],
    executeTool: async () => ({ success: false, error: 'falhou' }),
    isCancelled: () => false,
    confirmAction: async () => true,
    hooks: { onToolResult: (e) => results.push(e) },
  });
  assert.equal(results[0].status, 'erro');
});

test('permissoes: tools de mutacao de skill sao de alto risco', () => {
  const call = (name) => ({ function: { name, arguments: '{}' } });
  assert.equal(isHighRiskToolCall(call('create_skill')), true);
  assert.equal(isHighRiskToolCall(call('update_skill')), true);
  assert.equal(isHighRiskToolCall(call('delete_skill')), true);
  assert.equal(isHighRiskToolCall(call('toggle_skill')), true);
  assert.equal(isHighRiskToolCall(call('read_skill')), false);
});

test('permissoes: undo_last_action e de alto risco', () => {
  assert.equal(isHighRiskToolCall({ function: { name: 'undo_last_action', arguments: '{}' } }), true);
});
