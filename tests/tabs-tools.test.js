import test from 'node:test';
import assert from 'node:assert/strict';
import { executeTabTool, isTabTool } from '../src/sidebar/tabs-tools.js';

const tc = (name, args) => ({ function: { name, arguments: JSON.stringify(args) } });

function stubChrome(overrides = {}) {
  const calls = [];
  globalThis.chrome = {
    tabs: {
      query: async (q) => { calls.push(['query', q]); return [{ id: 1, title: 'A', url: 'https://a/', active: true, index: 0, windowId: 1 }, { id: 2, title: 'B', url: 'https://b/', active: false, index: 1, windowId: 1 }]; },
      create: async (opts) => { calls.push(['create', opts]); return { id: 3, title: '', url: opts.url, active: opts.active, index: 2, windowId: 1 }; },
      get: async (id) => { calls.push(['get', id]); if (id === 2) return { id: 2, title: 'B', url: 'https://b/', active: false, index: 1, windowId: 1 }; throw new Error('not found'); },
      ...overrides,
    },
  };
  return calls;
}

test('isTabTool: apenas as tres tools de aba', () => {
  assert.equal(isTabTool('list_tabs'), true);
  assert.equal(isTabTool('open_tab'), true);
  assert.equal(isTabTool('switch_context'), true);
  assert.equal(isTabTool('click'), false);
});

test('list_tabs: retorna abas resumidas e contextTabId', async () => {
  stubChrome();
  const res = await executeTabTool(tc('list_tabs', {}), { getContextTabId: () => 1 });
  assert.equal(res.success, true);
  assert.equal(res.contextTabId, 1);
  assert.equal(res.tabs.length, 2);
  assert.equal(res.tabs[1].title, 'B');
});

test('open_tab: valida URL e abre inativa por padrao', async () => {
  const calls = stubChrome();
  const res = await executeTabTool(tc('open_tab', { url: 'https://ex.com' }), {});
  assert.equal(res.success, true);
  assert.equal(res.tab.id, 3);
  assert.deepEqual(calls[0], ['create', { url: 'https://ex.com', active: false }]);
  assert.deepEqual(await executeTabTool(tc('open_tab', { url: 'chrome://extensions' }), {}), { success: false, error: 'URL invalida: use http(s)' });
});

test('switch_context: troca para aba existente, erro para inexistente', async () => {
  stubChrome();
  let switched = null;
  const res = await executeTabTool(tc('switch_context', { tabId: 2 }), { onSwitchContext: async (id) => { switched = id; }, getContextTabId: () => switched });
  assert.equal(res.success, true);
  assert.equal(switched, 2);
  assert.equal((await executeTabTool(tc('switch_context', { tabId: 99 }), {})).success, false);
});
