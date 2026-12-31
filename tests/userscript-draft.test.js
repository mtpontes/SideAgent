import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMatchPattern, deriveScriptName, buildUserscriptDraft } from '../src/core/userscript-draft.js';
import { parseUserscriptMeta } from '../src/core/userscript-meta.js';

test('buildMatchPattern deriva match de http/https sem query nem hash', () => {
  assert.equal(
    buildMatchPattern('https://example.com/docs/guia?a=1#top'),
    'https://example.com/docs/guia*',
  );
  assert.equal(buildMatchPattern('http://localhost:3000/x'), 'http://localhost:3000/x*');
  assert.equal(buildMatchPattern('https://example.com/'), 'https://example.com/*');
  assert.equal(buildMatchPattern('https://example.com'), 'https://example.com/*');
});

test('buildMatchPattern retorna null para esquemas invalidos', () => {
  assert.equal(buildMatchPattern('nao-e-url'), null);
  assert.equal(buildMatchPattern('chrome://extensions'), null);
  assert.equal(buildMatchPattern('file:///x'), null);
  assert.equal(buildMatchPattern(''), null);
  assert.equal(buildMatchPattern(null), null);
  assert.equal(buildMatchPattern(undefined), null);
});

test('deriveScriptName normaliza titulo, usa fallback e trunca em 60', () => {
  assert.equal(deriveScriptName('  Meu \nTitulo  ', 'https://example.com'), 'Meu Titulo');
  assert.equal(deriveScriptName('', 'https://example.com/x'), 'Script em example.com');
  assert.equal(deriveScriptName('   ', 'http://a.b/c'), 'Script em a.b');
  assert.equal(deriveScriptName('', 'nao-e-url'), 'Script da pagina');
  const truncated = deriveScriptName('a'.repeat(70), 'https://example.com');
  assert.equal(truncated, `${'a'.repeat(57)}...`);
  assert.equal(truncated.length, 60);
});

test('buildUserscriptDraft monta source valido com round-trip via parseUserscriptMeta', () => {
  const code = 'document.title = "oi";\nconsole.log(1);\n';
  const draft = buildUserscriptDraft({
    code,
    url: 'https://exemplo.com/docs/guia?x=1#secao',
    title: 'Guia',
  });
  assert.ok(draft);
  assert.equal(draft.name, 'Guia');
  assert.equal(draft.namespace, 'sideagent');
  assert.equal(draft.version, '1.0.0');
  assert.equal(draft.match, 'https://exemplo.com/docs/guia*');
  assert.equal(draft.code, code.trim());
  assert.ok(draft.description.includes('https://exemplo.com/docs/guia'));
  assert.ok(!draft.description.includes('?'));
  assert.ok(!draft.description.includes('#'));
  assert.ok(draft.source.endsWith(`\n${code.trim()}\n`));

  const { meta, errors } = parseUserscriptMeta(draft.source);
  assert.deepEqual(errors, []);
  assert.equal(meta.name, 'Guia');
  assert.equal(meta.version, '1.0.0');
  assert.deepEqual(meta.matches, ['https://exemplo.com/docs/guia*']);
  assert.equal(meta.runAt, 'document-idle');
  assert.deepEqual(meta.grants, ['none']);
});

test('buildUserscriptDraft usa match raiz /* para URL sem path', () => {
  const draft = buildUserscriptDraft({ code: 'x()', url: 'https://example.com/' });
  assert.ok(draft);
  assert.equal(draft.match, 'https://example.com/*');
  assert.ok(draft.source.includes('// @match        https://example.com/*\n'));
});

test('buildUserscriptDraft aplica fallback e truncamento de nome', () => {
  const draft = buildUserscriptDraft({ code: 'x()', url: 'https://example.com/p' });
  assert.ok(draft);
  assert.equal(draft.name, 'Script em example.com');

  const long = buildUserscriptDraft({ code: 'x()', url: 'https://example.com/p', title: 'X'.repeat(80) });
  assert.ok(long);
  assert.equal(long.name, `${'X'.repeat(57)}...`);

  const multiline = buildUserscriptDraft({ code: 'x()', url: 'https://example.com/p', title: 'A\nB   C' });
  assert.ok(multiline);
  assert.equal(multiline.name, 'A B C');
  assert.deepEqual(parseUserscriptMeta(multiline.source).errors, []);
});

test('buildUserscriptDraft limita description a 120 chars', () => {
  const draft = buildUserscriptDraft({
    code: 'x()',
    url: `https://example.com/${'p'.repeat(200)}`,
    title: 'T',
  });
  assert.ok(draft);
  assert.ok(draft.description.length <= 120);
  assert.deepEqual(parseUserscriptMeta(draft.source).errors, []);
});

test('buildUserscriptDraft retorna null para codigo vazio ou URL invalida', () => {
  assert.equal(buildUserscriptDraft({ code: '', url: 'https://example.com' }), null);
  assert.equal(buildUserscriptDraft({ code: '   \n  ', url: 'https://example.com' }), null);
  assert.equal(buildUserscriptDraft({ code: 'x()', url: 'nao-e-url' }), null);
  assert.equal(buildUserscriptDraft({ code: 'x()', url: 'chrome://extensions' }), null);
  assert.equal(buildUserscriptDraft({ code: 'x()', url: 'file:///x' }), null);
  assert.equal(buildUserscriptDraft(), null);
  assert.equal(buildUserscriptDraft({}), null);
});