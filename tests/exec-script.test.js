import test from 'node:test';
import assert from 'node:assert/strict';
import { execInPage } from '../src/background/exec-script.js';

function mockUserScripts(handler) {
  globalThis.chrome = { userScripts: { execute: handler } };
}

test('execInPage aguarda Promise e serializa objeto como JSON', async () => {
  mockUserScripts(async ({ js }) => [{ result: await eval(js[0].code) }]);
  const res = await execInPage(1, 'Promise.resolve({ ok: 1, n: 2 })', 1000);
  assert.deepEqual(res, { success: true, result: '{"ok":1,"n":2}' });
});

test('execInPage serializa string, undefined e erro de codigo', async () => {
  mockUserScripts(async ({ js }) => [{ result: await eval(js[0].code) }]);
  assert.deepEqual(await execInPage(1, '"abc"', 1000), { success: true, result: 'abc' });
  assert.deepEqual(await execInPage(1, 'undefined', 1000), { success: true, result: null });
  const err = await execInPage(1, 'throw new Error("falhou")', 1000);
  assert.equal(err.success, false);
  assert.equal(err.error, 'falhou');
});

test('execInPage faz fallback quando userScripts nao existe', async () => {
  globalThis.chrome = {};
  const res = await execInPage(1, '1 + 1', 1000);
  assert.equal(res.needFallback, true);
  assert.match(res.reason, /userScripts indisponivel/);
});

test('execInPage respeita timeout de execucao', async () => {
  mockUserScripts(() => new Promise(() => {}));
  const res = await execInPage(1, '1', 100);
  assert.equal(res.success, false);
  assert.match(res.error, /Tempo esgotado/);
});
