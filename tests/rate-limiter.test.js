import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRateLimit, createRateLimiter, parseRetryAfter, backoffDelay, parseRateLimitHeaders, formatRateLimitInfo } from '../src/core/rate-limiter.js';

test('normalizeRateLimit: local desligado, nuvem 20/min por padrao', () => {
  assert.equal(normalizeRateLimit({}, { local: true }).enabled, false);
  assert.equal(normalizeRateLimit({}, { local: false }).maxRequests, 20);
  assert.equal(normalizeRateLimit({ maxRequests: 0 }, { local: false }).enabled, false);
  assert.equal(normalizeRateLimit({ maxRequests: 5, maxRetries: 1 }).maxRequests, 5);
});

test('createRateLimiter: janela deslizante libera apos windowMs', () => {
  let t = 0;
  const limiter = createRateLimiter({ maxRequests: 2, windowMs: 1000, now: () => t });
  assert.equal(limiter.tryAcquire().allowed, true);
  assert.equal(limiter.tryAcquire().allowed, true);
  const denied = limiter.tryAcquire();
  assert.equal(denied.allowed, false);
  assert.equal(denied.retryAfterMs, 1000);
  t = 1001;
  assert.equal(limiter.tryAcquire().allowed, true);
  assert.equal(limiter.remaining(), 1);
});

test('parseRetryAfter: segundos e data HTTP', () => {
  assert.equal(parseRetryAfter('2'), 2000);
  assert.equal(parseRetryAfter('0'), 0);
  assert.equal(parseRetryAfter('99'), 30000);
  const future = new Date(Date.now() + 5000).toUTCString();
  assert.ok(Math.abs(parseRetryAfter(future) - 5000) < 1000);
  assert.equal(parseRetryAfter('lixo'), null);
});

test('backoffDelay: exponencial com teto', () => {
  assert.equal(backoffDelay(1, { baseMs: 1000, maxMs: 8000 }), 1000);
  assert.equal(backoffDelay(2, { baseMs: 1000, maxMs: 8000 }), 2000);
  assert.equal(backoffDelay(3, { baseMs: 1000, maxMs: 8000 }), 4000);
  assert.equal(backoffDelay(10, { baseMs: 1000, maxMs: 8000 }), 8000);
});

test('parseRateLimitHeaders: anthropic e openai-style', () => {
  const h = new Headers({ 'anthropic-ratelimit-requests-remaining': '42', 'anthropic-ratelimit-requests-reset': '5s' });
  assert.deepEqual(parseRateLimitHeaders(h), { remaining: '42', reset: '5s' });
  assert.equal(parseRateLimitHeaders(new Headers()), null);
});

test('formatRateLimitInfo: reset curto mantem label e title iguais', () => {
  const r = formatRateLimitInfo({ remaining: '17', reset: '60' });
  assert.deepEqual(r, { label: 'Cota: 17 (reset 60)', title: 'Cota: 17 (reset 60)' });
});

test('formatRateLimitInfo: reset longo trunca no label e title preserva completo', () => {
  const reset = 'Wed, 30 Dec 2026 23:59:59 GMT';
  const r = formatRateLimitInfo({ remaining: '3', reset });
  assert.equal(r.label, 'Cota: 3 (reset Wed, 30 Dec 2026...)');
  assert.equal(r.title, `Cota: 3 (reset ${reset})`);
});

test('formatRateLimitInfo: remaining 0 aparece como 0', () => {
  const r = formatRateLimitInfo({ remaining: 0, reset: null });
  assert.equal(r.label, 'Cota: 0');
  assert.equal(r.title, 'Cota: 0');
});

test('formatRateLimitInfo: sem info/remaining devolve null; sem reset nao ha sufixo', () => {
  assert.equal(formatRateLimitInfo(null), null);
  assert.equal(formatRateLimitInfo({ remaining: null }), null);
  assert.deepEqual(formatRateLimitInfo({ remaining: '5' }), { label: 'Cota: 5', title: 'Cota: 5' });
  assert.deepEqual(formatRateLimitInfo({ remaining: '5', reset: '  ' }), { label: 'Cota: 5', title: 'Cota: 5' });
});
