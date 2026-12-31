import test from 'node:test';
import assert from 'node:assert/strict';
import { runAgentLoop } from '../src/sidebar/agent.js';
import { resolveModelMeta } from '../src/core/model-context.js';

const user = (content) => ({ role: 'user', content });

test('agent usa context budget quando habilitado e preserva mensagem atual', async () => {
  const seen = [];
  const budgets = [];
  const provider = {
    id: 'fake',
    async chat(messages) {
      seen.push(messages);
      return { role: 'assistant', content: 'ok' };
    },
  };
  const history = [];
  for (let i = 0; i < 60; i++) {
    history.push(user(`antiga ${i} ${'texto '.repeat(30)}`));
    history.push({ role: 'assistant', content: `resposta ${i} ${'mais '.repeat(30)}` });
  }
  history.push(user('mensagem atual'));
  const meta = resolveModelMeta({ providerId: 'ollama', modelId: 'x', local: true, override: { contextWindow: 8000 } });
  const result = await runAgentLoop({
    provider,
    model: 'x',
    history,
    executeTool: async () => ({ success: true }),
    isCancelled: () => false,
    contextEnabled: true,
    contextMeta: meta,
    hooks: { onContextBudget: (stats) => budgets.push(stats) },
  });
  assert.equal(seen.length, 1);
  assert.equal(budgets.length, 1);
  assert.equal(budgets[0].omittedMessages > 0, true);
  assert.equal(seen[0].at(-1).content, 'mensagem atual');
  assert.equal(history.at(-1).content, 'ok');
  assert.equal(result, undefined);
});

test('agent reduz orcamento e tenta de novo em CONTEXT_LENGTH_EXCEEDED', async () => {
  let call = 0;
  const sizes = [];
  const retries = [];
  const errors = [];
  const providerErrors = [];
  const iterations = [];
  const provider = {
    id: 'fake',
    async chat(messages) {
      call++;
      sizes.push(messages.length);
      if (call === 1) {
        const err = new Error('contexto excedido');
        err.code = 'CONTEXT_LENGTH_EXCEEDED';
        throw err;
      }
      return { role: 'assistant', content: 'depois do retry' };
    },
  };
  const history = [];
  for (let i = 0; i < 40; i++) {
    history.push(user(`antiga ${i} ${'texto '.repeat(25)}`));
    history.push({ role: 'assistant', content: `resposta ${i} ${'mais '.repeat(25)}` });
  }
  history.push(user('atual'));
  const meta = resolveModelMeta({ providerId: 'ollama', modelId: 'x', local: true, override: { contextWindow: 8000 } });
  await runAgentLoop({
    provider,
    model: 'x',
    history,
    executeTool: async () => ({ success: true }),
    isCancelled: () => false,
    contextEnabled: true,
    contextMeta: meta,
    hooks: {
      onContextRetry: (info) => retries.push(info),
      onError: (text) => errors.push(text),
      onProviderError: (e) => providerErrors.push(e),
      onIteration: (n) => iterations.push(n),
    },
  });
  assert.equal(call, 2);
  assert.equal(retries.length, 1);
  assert.equal(retries[0].scale, 0.75);
  assert.equal(sizes[1] <= sizes[0], true);
  assert.equal(history.at(-1).content, 'depois do retry');
  assert.deepEqual(errors, []);
  // retry nao gera erro de provider nem duplica a iteracao no card
  assert.deepEqual(providerErrors, []);
  assert.deepEqual(iterations, [1]);
});

test('agent mantem caminho antigo quando contextEnabled=false', async () => {
  let captured = null;
  const provider = {
    id: 'fake',
    async chat(messages, model, options) {
      captured = { messages, options };
      return { role: 'assistant', content: 'ok' };
    },
  };
  const history = [user('oi')];
  await runAgentLoop({
    provider,
    model: 'm',
    history,
    executeTool: async () => ({ success: true }),
    isCancelled: () => false,
  });
  assert.equal(captured.messages.length, 2);
  assert.equal(captured.messages[0].role, 'system');
  assert.equal(captured.messages[1].content, 'oi');
  assert.deepEqual(captured.options, {});
});
