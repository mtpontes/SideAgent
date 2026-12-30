import test from 'node:test';
import assert from 'node:assert/strict';
import { validateScriptSafety } from '../src/core/script-validator.js';

test('codigo simples nao tem achados', () => {
  const r = validateScriptSafety("document.querySelector('h1').textContent");
  assert.equal(r.sensitive, false);
  assert.deepEqual(r.findings, []);
});

test('detecta chrome.*, fetch, cookie e storage', () => {
  const r = validateScriptSafety("chrome.tabs.query({}); fetch('https://exemplo.com'); document.cookie; localStorage.setItem('k','v')");
  assert.equal(r.sensitive, true);
  assert.deepEqual(r.findings.map(f => f.id), ['chrome-api', 'fetch', 'cookie', 'local-storage']);
});

test('detecta XHR, WebSocket, eval e new Function', () => {
  const r = validateScriptSafety("new XMLHttpRequest(); const ws = new WebSocket('ws://x'); eval('1'); new Function('return 1')()");
  assert.deepEqual(r.findings.map(f => f.id), ['xhr', 'websocket', 'eval', 'new-function']);
});

test('detecta injecao de script e import dinamico', () => {
  const r = validateScriptSafety("const s = document.createElement('script'); s.src = 'https://x/y.js'; import('https://x/mod.js')");
  assert.deepEqual(r.findings.map(f => f.id), ['dynamic-import', 'script-injection', 'script-src']);
});

test('entrada nao-string nao quebra', () => {
  assert.deepEqual(validateScriptSafety(null), { sensitive: false, findings: [] });
  assert.deepEqual(validateScriptSafety(undefined), { sensitive: false, findings: [] });
});
