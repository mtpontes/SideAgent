import test from 'node:test';
import assert from 'node:assert/strict';
import { validateProviderBaseUrl, normalizeProviderHeaders, normalizeTimeout, maskSecret } from '../src/core/provider-config.js';

const localData = {};
const sessionData = {};
globalThis.chrome = {
  storage: {
    local: {
      async get(key) {
        const keys = Array.isArray(key) ? key : [key];
        const out = {};
        for (const k of keys) if (k in localData) out[k] = structuredClone(localData[k]);
        return out;
      },
      async set(obj) { for (const [k, v] of Object.entries(obj)) localData[k] = structuredClone(v); },
    },
    session: {
      async get(key) {
        const keys = Array.isArray(key) ? key : [key];
        const out = {};
        for (const k of keys) if (k in sessionData) out[k] = structuredClone(sessionData[k]);
        return out;
      },
      async set(obj) { for (const [k, v] of Object.entries(obj)) sessionData[k] = structuredClone(v); },
    },
    onChanged: { addListener() {} },
  },
};

const cfg = await import('../src/providers/config.js');

test('validateProviderBaseUrl: http so local/LAN, https remoto, sem credenciais', () => {
  assert.equal(validateProviderBaseUrl('http://localhost:1234/v1').ok, true);
  assert.equal(validateProviderBaseUrl('http://192.168.0.10:8000/v1').local, true);
  assert.equal(validateProviderBaseUrl('http://[::1]:11434').ok, true);
  assert.equal(validateProviderBaseUrl('http://example.com/api').ok, false);
  assert.equal(validateProviderBaseUrl('https://api.openai.com/v1').ok, true);
  assert.equal(validateProviderBaseUrl('https://user:pass@example.com').ok, false);
  assert.equal(validateProviderBaseUrl('ftp://localhost').ok, false);
  assert.equal(maskSecret('sk-1234567890'), 'sk-...90');
  assert.equal(normalizeTimeout(50), 1000);
  assert.equal(normalizeTimeout(999999), 120000);
  assert.deepEqual(normalizeProviderHeaders({ A: 1, '': 2, B: null }), { A: '1', B: '' });
});

test('config store: default local/session, api key local vs sessao, remover chave e ultimo provider/modelo', async () => {
  await cfg.initProviderConfig();
  const defaults = cfg.getProviderConfig('lmstudio');
  assert.equal(defaults.baseUrl, 'http://localhost:1234/v1');
  assert.equal(defaults.apiKey, '');

  await cfg.saveProviderConfig('lmstudio', { baseUrl: 'http://localhost:1234/v1', headers: { 'X-Test': '1' }, defaultModel: 'local-model', timeoutMs: 5000 });
  assert.equal(cfg.getProviderConfig('lmstudio').defaultModel, 'local-model');

  await cfg.saveProviderConfig('openai', { baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-local' }, { rememberKey: true });
  let openai = cfg.getProviderConfig('openai');
  assert.equal(openai.apiKey, 'sk-local');
  assert.equal(openai.hasLocalKey, true);
  assert.equal(localData['providers:config'].openai.apiKey, 'sk-local');

  await cfg.saveProviderConfig('openai', { apiKey: 'sk-session' }, { rememberKey: false });
  openai = cfg.getProviderConfig('openai');
  assert.equal(openai.apiKey, 'sk-session');
  assert.equal(openai.hasSessionKey, true);
  assert.equal(localData['providers:config'].openai.apiKey, undefined);
  assert.equal(sessionData['providers:sessionSecrets'].openai, 'sk-session');

  await cfg.removeProviderKey('openai');
  openai = cfg.getProviderConfig('openai');
  assert.equal(openai.apiKey, '');
  assert.equal(openai.hasLocalKey, false);
  assert.equal(openai.hasSessionKey, false);

  await cfg.saveLastProviderModel('ollama', 'llama3.1');
  assert.deepEqual(await cfg.getLastProviderModel(), { providerId: 'ollama', model: 'llama3.1' });

  await cfg.resetProviderConfig('lmstudio');
  assert.equal(cfg.getProviderConfig('lmstudio').defaultModel, '');
});
