import test from 'node:test';
import assert from 'node:assert/strict';
import { compareVersion } from '../src/core/userscript-version.js';

test('compareVersion igualdade e padding de partes', () => {
  assert.equal(compareVersion('1.2', '1.2'), 0);
  assert.equal(compareVersion('1.2', '1.2.0'), 0);
  assert.equal(compareVersion('0', '0.0.0'), 0);
});

test('compareVersion comparacao numerica por parte', () => {
  assert.equal(compareVersion('1.2.3', '1.2.4'), -1);
  assert.equal(compareVersion('1.10', '1.9'), 1);
  assert.equal(compareVersion('2', '1.99.99'), 1);
  assert.equal(compareVersion('1.2a.3', '1.2.4'), -1);
  assert.equal(compareVersion('1.2a.3', '1.2.3'), 0);
});

test('compareVersion pre-release e menor que release', () => {
  assert.equal(compareVersion('1.2.3-beta.1', '1.2.3'), -1);
  assert.equal(compareVersion('1.2.3', '1.2.3-beta.1'), 1);
  assert.equal(compareVersion('1.2.3-beta.1', '1.2.3-beta.1'), 0);
  assert.equal(compareVersion('1.2.3-beta.2', '1.2.3-beta.10'), -1);
  assert.equal(compareVersion('1.2.3-alpha', '1.2.3-beta'), -1);
});

test('compareVersion com ausentes/vazios', () => {
  assert.equal(compareVersion('', ''), 0);
  assert.equal(compareVersion('1.0', ''), 1);
  assert.equal(compareVersion('', '1.0'), -1);
});
