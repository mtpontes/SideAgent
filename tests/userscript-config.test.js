import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseWorld, mapRunAt, mapInjectInto, scriptRegistrationId, userScriptWorldId } from '../src/core/userscript-config.js';

test('chooseWorld: default MAIN; content/DOM vao para USER_SCRIPT', () => {
  assert.equal(chooseWorld({}), 'MAIN');
  assert.equal(chooseWorld({ injectInto: 'page' }), 'MAIN');
  assert.equal(chooseWorld({ injectInto: 'auto' }), 'MAIN');
  assert.equal(chooseWorld({ injectInto: 'content' }), 'USER_SCRIPT');
  assert.equal(chooseWorld({ sandbox: 'DOM' }), 'USER_SCRIPT');
  assert.equal(chooseWorld({ sandbox: 'raw' }), 'MAIN');
  assert.equal(chooseWorld({ sandbox: 'JavaScript' }), 'MAIN');
});

test('mapRunAt e mapInjectInto', () => {
  assert.equal(mapRunAt({}), 'document_idle');
  assert.equal(mapRunAt({ runAt: 'document-start' }), 'document_start');
  assert.equal(mapRunAt({ runAt: 'document-end' }), 'document_end');
  assert.equal(mapRunAt({ runAt: 'document-body' }), 'document_end');
  assert.equal(mapRunAt({ runAt: 'context-menu' }), 'document_idle');
  assert.equal(mapInjectInto({ injectInto: 'page' }), 'page');
  assert.equal(mapInjectInto({ injectInto: 'content' }), 'content');
  assert.equal(mapInjectInto({}), 'auto');
});

test('ids de registro/world', () => {
  assert.equal(scriptRegistrationId('abc'), 'us-abc');
  assert.equal(userScriptWorldId('abc'), 'us-abc');
});
