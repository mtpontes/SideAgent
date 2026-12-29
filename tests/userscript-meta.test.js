import test from 'node:test';
import assert from 'node:assert/strict';
import { parseUserscriptMeta, pickLocalized } from '../src/core/userscript-meta.js';

const BASE_SCRIPT = `// ==UserScript==
// @name         Meu Script
// @namespace    https://example.com
// @version      1.2.3
// @description  Faz algo
// @author       Alguem
// @match        *://*.example.com/*
// @include      https://example.com/*
// @include      /^https:\\/\\/foo\\.test\\//
// @exclude      *://*.example.com/admin*
// @exclude-match *://bad.example.com/*
// @grant        GM_getValue
// @grant        GM.setValue
// @grant        unsafeWindow
// @connect      example.com
// @connect      *
// @require      https://cdn.example.com/lib.js#sha256=abc
// @resource     logo https://example.com/logo.png
// @run-at       document-start
// @noframes
// ==/UserScript==
`;

test('parseUserscriptMeta extrai campos, arrays, resources, SRI e i18n', () => {
  const source = BASE_SCRIPT.replace(
    '// @author       Alguem\n',
    '// @author       Alguem\n// @name:pt-BR    Meu Script BR\n// @name:en       My Script\n// @description:en Does something\n'
  );
  const { meta, metaStr, errors, warnings } = parseUserscriptMeta(source);

  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
  assert.equal(meta.name, 'Meu Script');
  assert.equal(meta.namespace, 'https://example.com');
  assert.equal(meta.version, '1.2.3');
  assert.equal(meta.description, 'Faz algo');
  assert.equal(meta.author, 'Alguem');
  assert.equal(meta.runAt, 'document-start');
  assert.equal(meta.noframes, true);
  assert.deepEqual(meta.matches, ['*://*.example.com/*']);
  assert.deepEqual(meta.includes, ['https://example.com/*', '/^https:\\/\\/foo\\.test\\//']);
  assert.deepEqual(meta.excludes, ['*://*.example.com/admin*']);
  assert.deepEqual(meta.excludeMatches, ['*://bad.example.com/*']);
  assert.deepEqual(meta.grants, ['GM_getValue', 'GM.setValue', 'unsafeWindow']);
  assert.deepEqual(meta.connects, ['example.com', '*']);
  assert.deepEqual(meta.requires, ['https://cdn.example.com/lib.js#sha256=abc']);
  assert.deepEqual(meta.resources, { logo: 'https://example.com/logo.png' });
  assert.deepEqual(meta.i18n.name, { 'pt-br': 'Meu Script BR', en: 'My Script' });
  assert.deepEqual(meta.i18n.description, { en: 'Does something' });
  assert.equal(meta.options.check_for_updates, true);
  assert.equal(meta.options.run_at, 'document-start');
  assert.equal(metaStr.startsWith('// ==UserScript=='), true);
  assert.equal(metaStr.endsWith('// ==/UserScript=='), true);
});

test('parseUserscriptMeta normaliza BOM/CRLF e aceita texto ao redor com warning', () => {
  const source = '\uFEFF/* comentario */\r\n// ==UserScript==\r\n// @name X\r\n// @version 1.0\r\n// ==/UserScript==\r\n// fim';
  const { meta, metaStr, errors, warnings } = parseUserscriptMeta(source);

  assert.deepEqual(errors, []);
  assert.equal(meta.name, 'X');
  assert.equal(meta.runtime, undefined);
  assert.equal(metaStr.includes('\r'), false);
  assert.equal(warnings.some((w) => w.includes('antes do bloco')), true);
  assert.equal(warnings.some((w) => w.includes('depois do bloco')), false);
});

test('parseUserscriptMeta aliases, flags, duplicados e fallback localizado', () => {
  const source = `// ==UserScript==
// @name:en Localized Name
// @description:pt-BR Descricao
// @version 2.0
// @homepageURL https://home.example/
// @website https://ignored.example/
// @iconURL https://example.com/i.png
// @defaulticon https://example.com/ignored.png
// @icon64 https://example.com/i64.png
// @grant GM_getValue
// @grant GM_getValue
// @noframes
// @unwrap
// @downloadURL https://example.com/x.user.js
// ==/UserScript==`;
  const { meta, errors } = parseUserscriptMeta(source);

  assert.deepEqual(errors, []);
  assert.equal(meta.name, 'Localized Name');
  assert.equal(meta.description, 'Descricao');
  assert.equal(meta.homepageURL, 'https://home.example/');
  assert.equal(meta.icon, 'https://example.com/i.png');
  assert.equal(meta.icon64, 'https://example.com/i64.png');
  assert.deepEqual(meta.grants, ['GM_getValue', 'GM_getValue']);
  assert.equal(meta.noframes, true);
  assert.equal(meta.unwrap, true);
  assert.equal(meta.downloadURL, 'https://example.com/x.user.js');
});

test('parseUserscriptMeta erros e warnings de validacao', () => {
  const { meta, errors, warnings } = parseUserscriptMeta(`// ==UserScript==
// @description sem nome
// @grant none
// @grant GM_getValue
// @resource somentenome
// @require file:///c:/local.js
// @foo bar
// ==/UserScript==`);

  assert.equal(meta.name, null);
  assert.equal(errors.some((e) => e.includes('@name')), true);
  assert.equal(errors.some((e) => e.includes('arquivo local')), true);
  assert.equal(warnings.some((w) => w.includes('@version ausente')), true);
  assert.equal(warnings.some((w) => w.includes('none prevalece')), true);
  assert.equal(warnings.some((w) => w.includes('@resource invalido')), true);
  assert.equal(warnings.some((w) => w.includes('desconhecido')), true);
});

test('parseUserscriptMeta bloco ausente/malformado', () => {
  const noBlock = parseUserscriptMeta('console.log(1)');
  assert.equal(noBlock.meta, null);
  assert.equal(noBlock.errors[0].includes('nao encontrado'), true);

  const unclosed = parseUserscriptMeta('// ==UserScript==\n// @name X\n');
  assert.equal(unclosed.meta, null);
  assert.equal(unclosed.errors[0].includes('sem fechamento'), true);
});

test('pickLocalized escolhe locale exato, idioma e fallback default', () => {
  const meta = {
    name: 'Default',
    description: 'Default desc',
    i18n: {
      name: { 'pt-br': 'Nome BR', en: 'Name EN' },
      description: { 'pt-br': 'Desc BR', pt: 'Desc PT' },
    },
  };

  assert.equal(pickLocalized(meta, 'name', 'pt-BR'), 'Nome BR');
  assert.equal(pickLocalized(meta, 'name', 'pt-BR-x'), 'Nome BR');
  assert.equal(pickLocalized(meta, 'name', 'es-ES'), 'Default');
  assert.equal(pickLocalized(meta, 'name', ''), 'Default');
  assert.equal(pickLocalized(meta, 'description', 'pt-PT'), 'Desc PT');
});
