import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeToolResult, formatActivityEntry, truncateThinking, summarizeArgs, formatIteration, formatContextRetry, formatProviderError } from '../src/core/activity.js';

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

test('formatActivityEntry: args resumidos e status nao-ok', () => {
  assert.equal(formatActivityEntry({ name: 'click', summary: 'ok', args: { selector: '#a' }, durationMs: 5 }), 'click: ok (selector: #a) (5ms)');
  assert.equal(formatActivityEntry({ name: 'click', summary: 'bloqueado pela politica', status: 'blocked', args: { selector: '#a' } }), 'click: bloqueado pela politica [blocked] (selector: #a)');
  assert.equal(summarizeArgs({ a: 'x'.repeat(100) }).length, 83);
  assert.equal(summarizeArgs(null), '');
});

test('helpers de iteracao, retry e erro do provider', () => {
  assert.equal(formatIteration(2), 'Iteracao 2');
  assert.equal(formatContextRetry({ scale: 0.75 }), 'Contexto excedido; reduzindo orcamento (75%)');
  assert.equal(formatProviderError(new Error('boom')), 'Erro do provider: boom');
});

test('truncateThinking: normaliza espacos e trunca', () => {
  assert.equal(truncateThinking('  a\n b  '), 'a b');
  assert.equal(truncateThinking('x'.repeat(600)).length, 503);
});
