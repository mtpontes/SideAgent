import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeUsage, estimateCost, formatCost } from '../src/core/token-pricing.js';

test('normalizeUsage: formatos OpenAI, Anthropic, Gemini e Ollama', () => {
  assert.deepEqual(normalizeUsage({ prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 }), { input: 100, output: 20, total: 120 });
  assert.deepEqual(normalizeUsage({ input_tokens: 50, output_tokens: 5 }), { input: 50, output: 5, total: 55 });
  assert.deepEqual(normalizeUsage({ promptTokenCount: 10, candidatesTokenCount: 2, totalTokenCount: 12 }), { input: 10, output: 2, total: 12 });
  assert.deepEqual(normalizeUsage({ prompt_eval_count: 7, eval_count: 3 }), { input: 7, output: 3, total: 10 });
  assert.deepEqual(normalizeUsage({ input: 7, output: 3, total: 10 }), { input: 7, output: 3, total: 10 });
  assert.deepEqual(normalizeUsage({ input: 7, output: 3 }), { input: 7, output: 3, total: 10 });
  assert.equal(normalizeUsage(null), null);
  assert.equal(normalizeUsage({}), null);
  assert.equal(normalizeUsage({ prompt_tokens: 'x' }), null);
});

test('estimateCost: modelo conhecido precifica, desconhecido/local nao', () => {
  const priced = estimateCost('anthropic', 'claude-sonnet-4', { input_tokens: 1000000, output_tokens: 1000000 });
  assert.equal(priced.priced, true);
  assert.equal(priced.cost, 18);
  assert.equal(estimateCost('anthropic', 'modelo-x', { input_tokens: 10 }).priced, false);
  assert.equal(estimateCost('ollama', 'llama3.1', { prompt_eval_count: 10 }).priced, false);
  assert.equal(estimateCost('openai', 'gpt-4o-mini', null), null);
  // usage ja normalizado pelos adapters
  const normalized = estimateCost('anthropic', 'claude-sonnet-4', { input: 1000000, output: 1000000, total: 2000000 });
  assert.equal(normalized.priced, true);
  assert.equal(normalized.cost, 18);
});

test('formatCost: zeros, centavos e valores altos', () => {
  assert.equal(formatCost(0), '$0');
  assert.equal(formatCost(0.0012), '$0.0012');
  assert.equal(formatCost(1.5), '$1.50');
  assert.equal(formatCost(null), null);
});
