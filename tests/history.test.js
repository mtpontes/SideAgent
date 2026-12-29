import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeHistory, trimHistory } from '../src/core/history.js';
import { LIMITS } from '../src/shared/constants.js';

test('sanitizeHistory remove assistant com tool_calls e os tool results seguintes', () => {
  const saved = [
    { role: 'user', content: 'faz isso' },
    {
      role: 'assistant',
      content: '',
      tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'click', arguments: '{}' } }],
    },
    { role: 'tool', tool_call_id: 'call_1', content: '{"success":true}' },
    { role: 'assistant', content: 'feito' },
  ];

  assert.deepEqual(sanitizeHistory(saved), [
    { role: 'user', content: 'faz isso' },
    { role: 'assistant', content: 'feito' },
  ]);
});

test('sanitizeHistory remove tool results orfaos e assistant com tool_calls sem tools', () => {
  const saved = [
    { role: 'user', content: 'oi' },
    { role: 'tool', tool_call_id: 'orfa', content: 'x' },
    {
      role: 'assistant',
      content: 'chamando',
      tool_calls: [{ id: 'call_9', type: 'function', function: { name: 'type', arguments: '{}' } }],
    },
    { role: 'user', content: 'tchau' },
  ];

  assert.deepEqual(sanitizeHistory(saved), [
    { role: 'user', content: 'oi' },
    { role: 'user', content: 'tchau' },
  ]);
});

test('sanitizeHistory preserva historico normal e nao muta a entrada', () => {
  const saved = [
    { role: 'user', content: 'oi' },
    { role: 'assistant', content: 'ola' },
  ];
  const copy = structuredClone(saved);

  const result = sanitizeHistory(saved);

  assert.deepEqual(result, saved);
  assert.deepEqual(saved, copy);
  assert.notEqual(result, saved);
});

test('sanitizeHistory tolera entrada vazia ou invalida', () => {
  assert.deepEqual(sanitizeHistory(undefined), []);
  assert.deepEqual(sanitizeHistory([]), []);
});

test('trimHistory mantem apenas as ultimas MAX_SAVED_MESSAGES mensagens', () => {
  const messages = Array.from({ length: LIMITS.MAX_SAVED_MESSAGES + 5 }, (_, i) => ({
    role: 'user',
    content: `m${i}`,
  }));

  const trimmed = trimHistory(messages);

  assert.equal(trimmed.length, LIMITS.MAX_SAVED_MESSAGES);
  assert.equal(trimmed[0].content, 'm5');
  assert.equal(trimmed.at(-1).content, `m${LIMITS.MAX_SAVED_MESSAGES + 4}`);
});
