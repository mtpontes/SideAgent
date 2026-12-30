import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeToolResult, formatActivityEntry, truncateThinking } from '../src/core/activity.js';

test('summarizeToolResult: erro, screenshot, cache e contagens', () => {
  assert.equal(summarizeToolResult('click', { success: false, error: 'nao encontrado' }), 'erro: nao encontrado');
  assert.equal(summarizeToolResult('screenshot', { success: true, screenshot: 'data:...' }), 'screenshot capturado');
  assert.equal(summarizeToolResult('get_page_context', { cached: true }), 'ok (cache)');
  assert.equal(summarizeToolResult('list_tabs', { tabs: [{}, {}] }), 'ok (2 abas)');
  assert.equal(summarizeToolResult('click', { success: true }), 'ok');
  assert.equal(summarizeToolResult('x', null), 'sem resultado');
});

test('formatActivityEntry: inclui duracao quando finita', () => {
  assert.equal(formatActivityEntry({ name: 'click', summary: 'ok', durationMs: 12.4 }), 'click: ok (12ms)');
  assert.equal(formatActivityEntry({ name: 'click', summary: 'ok' }), 'click: ok');
});

test('truncateThinking: normaliza espacos e trunca', () => {
  assert.equal(truncateThinking('  a\n b  '), 'a b');
  assert.equal(truncateThinking('x'.repeat(600)).length, 503);
});
