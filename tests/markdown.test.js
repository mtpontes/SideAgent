import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMarkdown, parseInline } from '../src/core/markdown.js';

test('parseMarkdown extrai bloco de codigo cercado com linguagem', () => {
  const blocks = parseMarkdown('Antes\n```js\nconst a = 1;\n```\nDepois');
  assert.deepEqual(blocks, [
    { type: 'text', text: 'Antes' },
    { type: 'code', lang: 'js', code: 'const a = 1;' },
    { type: 'text', text: 'Depois' },
  ]);
});

test('parseMarkdown aceita bloco cercado indentado e remove a indentacao', () => {
  const blocks = parseMarkdown('1. Item:\n   ```\n   // @connect localhost\n   ```\n   fim');
  assert.deepEqual(blocks, [
    { type: 'text', text: '1. Item:' },
    { type: 'code', lang: '', code: '// @connect localhost' },
    { type: 'text', text: '   fim' },
  ]);
});

test('parseMarkdown mantem bloco sem fechamento ate o fim', () => {
  const blocks = parseMarkdown('```\nlinha 1\nlinha 2');
  assert.deepEqual(blocks, [{ type: 'code', lang: '', code: 'linha 1\nlinha 2' }]);
});

test('parseInline separa texto, inline code e negrito', () => {
  assert.deepEqual(parseInline('Use `curl` em **https** agora'), [
    { type: 'text', text: 'Use ' },
    { type: 'code', text: 'curl' },
    { type: 'text', text: ' em ' },
    { type: 'strong', text: 'https' },
    { type: 'text', text: ' agora' },
  ]);
});

test('parseInline nao interpreta markdown dentro de inline code', () => {
  assert.deepEqual(parseInline('`**nao**`'), [{ type: 'code', text: '**nao**' }]);
});
