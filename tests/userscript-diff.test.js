import test from 'node:test';
import assert from 'node:assert/strict';
import { diffLines, serializeDiff, summarizeDiff, DIFF_MAX_CHARS } from '../src/core/userscript-diff.js';

test('diff sem mudanca retorna so contexto', () => {
  const ops = diffLines('a\nb\nc', 'a\nb\nc');
  assert.deepEqual(ops, [
    { type: ' ', text: 'a' },
    { type: ' ', text: 'b' },
    { type: ' ', text: 'c' },
  ]);
  assert.deepEqual(summarizeDiff(ops), { added: 0, removed: 0, changed: 0 });
});

test('diff detecta adicao e remocao', () => {
  const ops = diffLines('a\nb\nc', 'a\nx\nc\nd');
  assert.deepEqual(ops, [
    { type: ' ', text: 'a' },
    { type: '-', text: 'b' },
    { type: '+', text: 'x' },
    { type: ' ', text: 'c' },
    { type: '+', text: 'd' },
  ]);
  assert.deepEqual(summarizeDiff(ops), { added: 2, removed: 1, changed: 3 });
});

test('diff detecta alteracao de metadata (rename de versao)', () => {
  const old = '// ==UserScript==\n// @version 1.0\n// ==/UserScript==';
  const next = '// ==UserScript==\n// @version 1.1\n// ==/UserScript==';
  const ops = diffLines(old, next);
  assert.deepEqual(ops, [
    { type: ' ', text: '// ==UserScript==' },
    { type: '-', text: '// @version 1.0' },
    { type: '+', text: '// @version 1.1' },
    { type: ' ', text: '// ==/UserScript==' },
  ]);
});

test('diff normaliza CRLF', () => {
  const ops = diffLines('a\r\nb', 'a\nb\nc');
  assert.deepEqual(ops, [
    { type: ' ', text: 'a' },
    { type: ' ', text: 'b' },
    { type: '+', text: 'c' },
  ]);
});

test('diff de textos vazios', () => {
  assert.deepEqual(diffLines('', ''), [{ type: ' ', text: '' }]);
  assert.deepEqual(diffLines('', 'x'), [{ type: '-', text: '' }, { type: '+', text: 'x' }]);
});

test('serializeDiff prefixa linhas e respeita limite', () => {
  const { text, truncated, added, removed } = serializeDiff(diffLines('a\nb', 'a\nc'));
  assert.equal(text, ' a\n-b\n+c');
  assert.equal(truncated, false);
  assert.equal(added, 1);
  assert.equal(removed, 1);
});

test('serializeDiff trunca em limite de chars', () => {
  const big = Array.from({ length: 2000 }, (_, i) => `linha ${i}`).join('\n');
  const res = serializeDiff(diffLines('', big), 100);
  assert.equal(res.truncated, true);
  assert.ok(res.text.length <= 100 + '\n... [diff truncado]'.length);
  assert.ok(res.text.endsWith('... [diff truncado]'));
  assert.ok(DIFF_MAX_CHARS > 0);
});
