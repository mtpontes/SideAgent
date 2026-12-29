import test from 'node:test';
import assert from 'node:assert/strict';
import { hostMatchesConnect, isConnectAllowed, normalizeConnectValue } from '../src/core/userscript-connect.js';

test('normalizeConnectValue e hostMatchesConnect', () => {
  assert.equal(normalizeConnectValue(' Example.COM/ '), 'example.com');
  assert.equal(hostMatchesConnect('example.com', 'example.com'), true);
  assert.equal(hostMatchesConnect('sub.example.com', 'example.com'), true);
  assert.equal(hostMatchesConnect('badexample.com', 'example.com'), false);
  assert.equal(hostMatchesConnect('a.b.example.com', '*.example.com'), true);
  assert.equal(hostMatchesConnect('example.com', '*.example.com'), true);
  assert.equal(hostMatchesConnect('anything.test', '*'), true);
  assert.equal(hostMatchesConnect('localhost', 'localhost'), true);
  assert.equal(hostMatchesConnect('127.0.0.1', '127.0.0.1'), true);
  assert.equal(hostMatchesConnect('127.0.0.2', '127.0.0.1'), false);
  assert.equal(hostMatchesConnect('example.com', 'd3g.cloudfront.net/'), false);
});

test('isConnectAllowed: grants, self, negacao e esquema', () => {
  assert.equal(isConnectAllowed('https://example.com/a', ['example.com']).allowed, true);
  assert.equal(isConnectAllowed('https://sub.example.com/a', ['example.com']).allowed, true);
  assert.equal(isConnectAllowed('https://other.test/a', ['example.com']).allowed, false);
  assert.equal(isConnectAllowed('https://other.test/a', []).allowed, false);
  assert.equal(isConnectAllowed('https://site.test/a', ['self'], 'https://site.test/page').allowed, true);
  assert.equal(isConnectAllowed('https://other.test/a', ['self'], 'https://site.test/page').allowed, false);
  assert.equal(isConnectAllowed('ftp://example.com/a', ['*']).allowed, false);
  assert.equal(isConnectAllowed('nao-e-url', ['*']).allowed, false);
  assert.equal(isConnectAllowed('https://example.com/a', ['*']).allowed, true);
});
