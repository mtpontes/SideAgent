import test from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS, SYSTEM_PROMPT } from '../src/core/tools.js';
import {
  isUserscriptTool,
  toolCallToUsCommand,
  normalizeUserscriptToolResult,
} from '../src/sidebar/userscript-tools.js';

function tc(name, args) {
  return { function: { name, arguments: JSON.stringify(args) } };
}

const SCRIPT_NAMES = [
  'get_scripts', 'get_script', 'create_script', 'update_script', 'delete_script',
  'toggle_script', 'check_update', 'apply_update', 'get_script_diff', 'get_script_logs',
];

test('TOOLS e SYSTEM_PROMPT expoem as 10 tools de userscript', () => {
  const names = TOOLS.map((t) => t.function.name);
  for (const name of SCRIPT_NAMES) {
    assert.equal(names.includes(name), true, `tool ausente: ${name}`);
  }
  assert.equal(SYSTEM_PROMPT.includes('get_scripts'), true);
  assert.equal(SYSTEM_PROMPT.includes('apply_update'), true);
  assert.equal(SYSTEM_PROMPT.includes('get_script_logs'), true);
});

test('isUserscriptTool e toolCallToUsCommand mapeiam todas as tools', () => {
  assert.equal(isUserscriptTool('get_scripts'), true);
  assert.equal(isUserscriptTool('execute_script'), false);

  assert.deepEqual(toolCallToUsCommand(tc('get_scripts', {})), { action: 'list', payload: {} });
  assert.deepEqual(toolCallToUsCommand(tc('get_script', { id: 'abc' })), {
    action: 'get', payload: { id: 'abc' },
  });
  assert.deepEqual(toolCallToUsCommand(tc('create_script', { code: '//code' })), {
    action: 'install', payload: { source: '//code', url: null },
  });
  assert.deepEqual(toolCallToUsCommand(tc('update_script', { id: 'abc', code: '//novo' })), {
    action: 'save', payload: { id: 'abc', source: '//novo' },
  });
  assert.deepEqual(toolCallToUsCommand(tc('delete_script', { id: 'abc' })), {
    action: 'delete', payload: { id: 'abc' },
  });
  assert.deepEqual(toolCallToUsCommand(tc('toggle_script', { id: 'abc', enabled: false })), {
    action: 'toggle', payload: { id: 'abc', enabled: false },
  });
  assert.deepEqual(toolCallToUsCommand(tc('check_update', { id: 'abc' })), {
    action: 'checkUpdate', payload: { id: 'abc' },
  });
  assert.deepEqual(toolCallToUsCommand(tc('apply_update', { id: 'abc' })), {
    action: 'applyUpdate', payload: { id: 'abc' },
  });
  assert.deepEqual(toolCallToUsCommand(tc('get_script_diff', { id: 'abc' })), {
    action: 'getScriptDiff', payload: { id: 'abc' },
  });
  assert.deepEqual(toolCallToUsCommand(tc('get_script_logs', { scriptId: 'abc', limit: 10 })), {
    action: 'logs', payload: { scriptId: 'abc', limit: 10 },
  });
  assert.deepEqual(toolCallToUsCommand(tc('get_script_logs', {})), {
    action: 'logs', payload: {},
  });
});

test('toolCallToUsCommand valida parametros obrigatorios', () => {
  assert.throws(() => toolCallToUsCommand(tc('get_script', {})), /requer id/);
  assert.throws(() => toolCallToUsCommand(tc('create_script', {})), /requer code/);
  assert.throws(() => toolCallToUsCommand(tc('update_script', { id: 'x' })), /requer code/);
  assert.throws(() => toolCallToUsCommand(tc('execute_script', { code: '1' })), /nao e de userscript/);
});

test('normalizeUserscriptToolResult formata respostas para o agente', () => {
  assert.deepEqual(normalizeUserscriptToolResult('get_scripts', {
    ok: true,
    scripts: [{ id: '1', name: 'A', namespace: 'ns', version: '1', matches: ['*://*/*'], enabled: true, pendingUpdate: { version: '2', sourceChanged: true } }],
  }), {
    success: true,
    scripts: [{ id: '1', name: 'A', namespace: 'ns', version: '1', matches: ['*://*/*'], enabled: true, pendingUpdate: { version: '2', sourceChanged: true } }],
  });

  assert.equal(normalizeUserscriptToolResult('get_script', {
    ok: true,
    script: {
      id: '1', enabled: true, code: '//codigo',
      meta: {
        name: 'A', namespace: 'ns', version: '1.0', description: 'd',
        runAt: 'document-start', matches: ['*://*/*'], includes: [], excludes: [],
        grants: ['GM_getValue'], connects: [], requires: [], resources: {},
      },
    },
  }).code, '//codigo');

  assert.deepEqual(normalizeUserscriptToolResult('create_script', {
    ok: true, id: '1', name: 'A', version: '1', updated: false, warnings: ['w'],
  }), { success: true, id: '1', name: 'A', version: '1', updated: false, warnings: ['w'] });

  assert.deepEqual(normalizeUserscriptToolResult('check_update', {
    ok: true, available: true, version: '2', currentVersion: '1', pendingUpdate: { version: '2' },
  }), {
    success: true, available: true, version: '2', currentVersion: '1', pendingUpdate: { version: '2' },
  });

  assert.deepEqual(normalizeUserscriptToolResult('apply_update', {
    ok: true, id: '1', version: '2', warnings: [],
  }), { success: true, id: '1', version: '2', warnings: [] });

  assert.deepEqual(normalizeUserscriptToolResult('get_script_diff', {
    ok: true, id: '1', available: true, currentVersion: '1', newVersion: '2',
    currentSize: 10, newSize: 12, added: 1, removed: 1, changed: 2, diff: '-a\n+b', truncated: false,
  }), {
    success: true, id: '1', available: true, currentVersion: '1', newVersion: '2',
    currentSize: 10, newSize: 12, added: 1, removed: 1, changed: 2, diff: '-a\n+b', truncated: false,
  });

  assert.deepEqual(normalizeUserscriptToolResult('delete_script', { ok: true, id: '1' }), { success: true, id: '1' });
  assert.deepEqual(normalizeUserscriptToolResult('toggle_script', { ok: true, enabled: true }), {
    success: true, id: undefined, enabled: true,
  });
  assert.deepEqual(normalizeUserscriptToolResult('get_script_logs', {
    ok: true, logs: [{ text: 'x' }],
  }), { success: true, logs: [{ text: 'x' }] });

  assert.deepEqual(normalizeUserscriptToolResult('get_scripts', { ok: false, error: 'falha' }), {
    success: false, error: 'falha',
  });
  assert.deepEqual(normalizeUserscriptToolResult('get_scripts', null), {
    success: false, error: 'Sem resposta do background',
  });
});

test('isUserJsUrl reconhece URLs http(s) .user.js', async () => {
  const { isUserJsUrl } = await import('../src/background/userscripts/install-intercept.js');
  assert.equal(isUserJsUrl('https://greasyfork.org/scripts/1/code/foo.user.js'), true);
  assert.equal(isUserJsUrl('https://greasyfork.org/scripts/1/foo.user.js?version=2'), true);
  assert.equal(isUserJsUrl('https://example.com/foo.js'), false);
  assert.equal(isUserJsUrl('https://example.com/foo.user.js.txt'), false);
  assert.equal(isUserJsUrl('chrome-extension://abc/foo.user.js'), false);
  assert.equal(isUserJsUrl('file:///tmp/foo.user.js'), false);
  assert.equal(isUserJsUrl('not-a-url'), false);
});
