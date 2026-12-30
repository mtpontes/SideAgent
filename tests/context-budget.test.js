import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LOCAL_CONTEXT,
  DEFAULT_CLOUD_CONTEXT,
  resolveModelMeta,
  extractContextWindowFromModelObject,
  buildContextBudget,
  estimateTokens,
  formatTokenCount,
} from '../src/core/model-context.js';
import { PAGE_CONTEXT_PREFIX } from '../src/shared/constants.js';

const user = (content) => ({ role: 'user', content });
const assistant = (content) => ({ role: 'assistant', content });

test('metadata: manual > provider > catalogo > fallback', () => {
  const catalog = resolveModelMeta({ providerId: 'openai', modelId: 'gpt-4o-mini' });
  assert.equal(catalog.contextWindow, 128000);
  assert.equal(catalog.source, 'catalog');

  const gemini = resolveModelMeta({ providerId: 'gemini', modelId: 'gemini-2.5-flash' });
  assert.equal(gemini.contextWindow, 1048576);

  const discovered = resolveModelMeta({ providerId: 'ollama', modelId: 'llama3.1:8b', local: true, discovered: { contextWindow: 4096 } });
  assert.equal(discovered.contextWindow, 4096);
  assert.equal(discovered.source, 'provider');

  const manual = resolveModelMeta({ providerId: 'ollama', modelId: 'llama3.1:8b', local: true, discovered: { contextWindow: 4096 }, override: { contextWindow: 30000 } });
  assert.equal(manual.contextWindow, 30000);
  assert.equal(manual.source, 'manual');

  const localUnknown = resolveModelMeta({ providerId: 'lmstudio', modelId: 'modelo-x', local: true });
  assert.equal(localUnknown.contextWindow, DEFAULT_LOCAL_CONTEXT);
  assert.equal(localUnknown.source, 'fallback');
  const cloudUnknown = resolveModelMeta({ providerId: 'custom', modelId: 'modelo-y', local: false });
  assert.equal(cloudUnknown.contextWindow, DEFAULT_CLOUD_CONTEXT);
});

test('metadata: extrai contexto de campos comuns/nested', () => {
  assert.equal(extractContextWindowFromModelObject({ context_length: 32768 }), 32768);
  assert.equal(extractContextWindowFromModelObject({ inputTokenLimit: 1048576 }), 1048576);
  assert.equal(extractContextWindowFromModelObject({ top_provider: { context_length: 64000 } }), 64000);
  assert.equal(extractContextWindowFromModelObject({ context_length: 10 }), null);
});

test('estimativa de tokens e formatacao', () => {
  assert.equal(estimateTokens('x'.repeat(300)), 100);
  assert.equal(formatTokenCount(32000), '32k');
  assert.equal(formatTokenCount(128000), '128k');
  assert.equal(formatTokenCount(1048576), '1M');
});

test('budget: janela pequena adapta historico, preserva atual/contexto e nao muta a entrada', () => {
  const model = resolveModelMeta({ providerId: 'ollama', modelId: 'local-x', local: true, override: { contextWindow: 12000 } });
  const history = [];
  for (let i = 0; i < 80; i++) {
    history.push(user(`pergunta antiga ${i} ${'detalhe '.repeat(10)}`));
    history.push(assistant(`resposta antiga ${i} ${'conteudo '.repeat(12)}`));
  }
  history.push({
    role: 'assistant',
    content: '',
    tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'click', arguments: '{"selector":"#x"}' } }],
  });
  history.push({ role: 'tool', tool_call_id: 'call_1', content: JSON.stringify({ success: true, text: 'ok' }) });
  history.push(user('mensagem atual importante'));
  const pageCtx = { role: 'system', content: `${PAGE_CONTEXT_PREFIX} - dados]\n{"title":"Atual"}` };
  history.push(pageCtx);
  const snapshot = JSON.stringify(history);

  const built = buildContextBudget({
    model,
    systemPrompt: 'system prompt curto',
    tools: [{ type: 'function', function: { name: 'click', description: 'clica', parameters: {} } }],
    history,
  });

  assert.equal(built.stats.fits, true);
  assert.equal(built.stats.omittedMessages > 0, true);
  assert.equal(built.stats.compactionApplied, true);
  assert.equal(built.stats.includedMessages > 0, true);
  assert.equal(built.messages.at(-1).content, 'mensagem atual importante');
  assert.ok(built.messages.some((m) => m.role === 'system' && m.content.includes(PAGE_CONTEXT_PREFIX)));
  assert.ok(built.messages.some((m) => m.role === 'system' && m.content.startsWith('[Contexto compactado')));
  assert.ok(built.stats.estimatedInputTokens <= built.stats.inputBudget);
  assert.equal(JSON.stringify(history), snapshot);

  // grupo assistant tool_calls + tool result nao pode ser quebrado
  const lastToolIdx = built.messages.findIndex((m) => m.role === 'tool');
  if (lastToolIdx >= 0) {
    assert.equal(built.messages[lastToolIdx - 1].role, 'assistant');
    assert.ok(Array.isArray(built.messages[lastToolIdx - 1].tool_calls));
  }
});

test('budget: janela grande mantem historico que janela pequena omite (troca de modelo)', () => {
  const history = [];
  for (let i = 0; i < 25; i++) {
    history.push(user(`pergunta ${i} ${'contexto '.repeat(20)}`));
    history.push(assistant(`resposta ${i} ${'detalhe '.repeat(20)}`));
  }
  const big = resolveModelMeta({ providerId: 'openai', modelId: 'gpt-4o' });
  const small = resolveModelMeta({ providerId: 'ollama', modelId: 'llama3.1', local: true, discovered: { contextWindow: 4096 } });
  const bigBuilt = buildContextBudget({ model: big, systemPrompt: 'sys', tools: [], history });
  const smallBuilt = buildContextBudget({ model: small, systemPrompt: 'sys', tools: [], history });
  assert.equal(bigBuilt.stats.omittedMessages, 0);
  assert.equal(smallBuilt.stats.omittedMessages > 0, true);
  assert.equal(smallBuilt.stats.includedMessages <= bigBuilt.stats.includedMessages, true);
  assert.ok(smallBuilt.stats.estimatedInputTokens <= smallBuilt.stats.inputBudget);
});

test('budget: reduz tools opcionais quando custo fixo estoura janela pequena', () => {
  const model = resolveModelMeta({ providerId: 'ollama', modelId: 'm', local: true, override: { contextWindow: 2048, maxOutputTokens: 256 } });
  const tools = [
    { type: 'function', function: { name: 'get_page_context', description: 'ctx', parameters: { type: 'object', properties: {} } } },
    { type: 'function', function: { name: 'mcp__srv__a', description: 'x'.repeat(4000), parameters: { type: 'object', properties: {} } } },
    { type: 'function', function: { name: 'list_skills', description: 'y'.repeat(4000), parameters: { type: 'object', properties: {} } } },
  ];
  const built = buildContextBudget({ model, systemPrompt: 'sys', tools, history: [user('oi')] });
  assert.equal(built.stats.toolsPruned.length > 0, true);
  assert.equal(built.tools.some((t) => t.function.name === 'get_page_context'), true);
  assert.equal(built.tools.some((t) => t.function.name.startsWith('mcp__')), false);
});

test('budget: budgetScale reduz orcamento e tool results longos sao limitados', () => {
  const model = resolveModelMeta({ providerId: 'openai', modelId: 'gpt-4o' });
  const history = [
    user('faz'),
    { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'get_script', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'c1', content: 'z'.repeat(10000) },
  ];
  const full = buildContextBudget({ model, systemPrompt: 'sys', tools: [], history });
  const half = buildContextBudget({ model, systemPrompt: 'sys', tools: [], history, budgetScale: 0.5 });
  assert.equal(half.stats.inputBudget < full.stats.inputBudget, true);
  assert.equal(full.stats.toolResultCap, 4000);
  assert.ok(full.messages.find((m) => m.role === 'tool').content.length <= 4000 + 30);
});
