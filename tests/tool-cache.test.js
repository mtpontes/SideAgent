import test from 'node:test';
import assert from 'node:assert/strict';
import { createToolCache, stableStringify, toolCacheKey, CACHEABLE_TOOLS, MUTATING_TOOLS } from '../src/core/tool-cache.js';

const tc = (name, args) => ({ function: { name, arguments: JSON.stringify(args) } });

test('assinatura ignora ordem de chaves', () => {
  assert.equal(toolCacheKey(tc('extract_text', { a: 1, b: 2 })), toolCacheKey(tc('extract_text', { b: 2, a: 1 })));
  assert.notEqual(toolCacheKey(tc('extract_text', { a: 1 })), toolCacheKey(tc('extract_text', { a: 2 })));
  assert.notEqual(toolCacheKey(tc('extract_text', {})), toolCacheKey(tc('extract_links', {})));
});

test('stableStringify ordena recursivamente', () => {
  assert.equal(stableStringify({ z: { b: 1, a: 2 }, a: [3, { d: 4, c: 5 }] }), '{"a":[3,{"c":5,"d":4}],"z":{"a":2,"b":1}}');
});

test('get/set e TTL com relogio injetado', () => {
  let t = 1000;
  const cache = createToolCache({ ttlMs: 15000, now: () => t });
  const call = tc('get_page_context', {});
  assert.equal(cache.get(call, 1), undefined);
  cache.set(call, 1, { ok: true });
  assert.deepEqual(cache.get(call, 1), { ok: true });
  t += 14999;
  assert.deepEqual(cache.get(call, 1), { ok: true });
  t += 1;
  assert.equal(cache.get(call, 1), undefined);
});

test('abas sao isoladas e invalidateTab limpa so a aba', () => {
  const cache = createToolCache();
  const call = tc('extract_text', { selector: 'h1' });
  cache.set(call, 1, 'um');
  cache.set(call, 2, 'dois');
  cache.invalidateTab(1);
  assert.equal(cache.get(call, 1), undefined);
  assert.equal(cache.get(call, 2), 'dois');
  cache.invalidateAll();
  assert.equal(cache.get(call, 2), undefined);
});

test('conjuntos de tools: leitura cacheavel, mutacoes invalidam', () => {
  assert.equal(CACHEABLE_TOOLS.has('get_page_context'), true);
  assert.equal(CACHEABLE_TOOLS.has('screenshot'), false);
  assert.equal(CACHEABLE_TOOLS.has('wait_for'), false);
  for (const name of ['click', 'type', 'execute_script', 'select_option', 'press_key', 'hover', 'scroll']) {
    assert.equal(MUTATING_TOOLS.has(name), true, name);
  }
});
