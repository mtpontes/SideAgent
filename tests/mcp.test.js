import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  parseSseText, createSseParser, mcpToolName, normalizeJsonSchema, normalizeMcpTools,
  mcpPolicyDecision, mcpContentToText, redactSecrets, validateHttpUrl,
} from '../src/core/mcp-protocol.js';
import { McpHttpTransport, McpTransportError } from '../src/background/mcp/http-client.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('parseSseText e createSseParser extraem mensagens JSON-RPC', () => {
  const text = 'event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"ok":true}}\n\ndata: [DONE]\n\n';
  assert.deepEqual(parseSseText(text), [{ jsonrpc: '2.0', id: 1, result: { ok: true } }]);
  const got = [];
  const parser = createSseParser((m) => got.push(m));
  parser('data: {"jsonrpc":"2.0","method":"notifications/tools/list_changed"}\n');
  parser('\n');
  assert.equal(got[0].method, 'notifications/tools/list_changed');
});

test('mcpToolName gera nome estavel e prefixado; schema e normalizado', () => {
  assert.equal(mcpToolName('Meu Servidor', 'ler arquivo'), 'mcp__meu_servidor__ler_arquivo');
  assert.equal(mcpToolName('a'.repeat(80), 'b'.repeat(80)).length <= 64, true);
  const schema = normalizeJsonSchema({ type: 'object', properties: { path: { type: 'string', description: 'x' } }, required: ['path'], extra: 1 });
  assert.deepEqual(Object.keys(schema.properties), ['path']);
  assert.equal(schema.extra, undefined);
  const tools = normalizeMcpTools({ name: 'fs' }, [{ name: 'read', description: 'Le', inputSchema: schema, annotations: { readOnlyHint: true } }]);
  assert.equal(tools[0].agentName, 'mcp__fs__read');
  assert.equal(tools[0].annotations.readOnlyHint, true);
});

test('politica MCP e destructive/ask/allow/deny', () => {
  assert.equal(mcpPolicyDecision({ toolName: 'x' }, {}), 'ask');
  assert.equal(mcpPolicyDecision({ toolName: 'x' }, { x: 'allow' }), 'allow');
  assert.equal(mcpPolicyDecision({ toolName: 'x', annotations: { destructiveHint: true } }, { x: 'allow' }), 'ask');
  assert.equal(mcpPolicyDecision({ toolName: 'x' }, { x: 'deny' }), 'deny');
});

test('conteudo MCP, redacao e validacao de URL', () => {
  assert.equal(mcpContentToText({ content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] }), 'a\nb');
  assert.equal(mcpContentToText({ content: [{ type: 'text', text: 'x'.repeat(20) }] }, 5), 'xxxxx\n... [truncado]');
  assert.equal(redactSecrets('Authorization: Bearer abc123 secret', ['abc123 secret']), 'Authorization: ***');
  assert.equal(validateHttpUrl('https://example.com/mcp').ok, true);
  assert.equal(validateHttpUrl('file:///etc/passwd').ok, false);
  assert.equal(validateHttpUrl('http://user:pass@localhost:1').ok, false);
});

test('McpHttpTransport: initialize, sessao, tools/list e SSE', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const payload = JSON.parse(init.body);
    calls.push(payload);
    if (payload.method === 'initialize') {
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: payload.id, result: { protocolVersion: '2025-06-18', capabilities: {} } }), {
        status: 200, headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': 'sess-1' },
      });
    }
    if (payload.method === 'notifications/initialized') return new Response('', { status: 202 });
    if (payload.method === 'tools/list') {
      const sse = `data: ${JSON.stringify({ jsonrpc: '2.0', id: payload.id, result: { tools: [{ name: 't', inputSchema: { type: 'object' } }] } })}\n\n`;
      return new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }
    return new Response('', { status: 200 });
  };
  const t = new McpHttpTransport({ url: 'http://127.0.0.1:9/mcp', headers: {} }, { fetchImpl });
  await t.initialize();
  assert.equal(t.sessionId, 'sess-1');
  const tools = await t.listTools();
  assert.equal(tools[0].name, 't');
  assert.equal(calls.some((c) => c.method === 'notifications/initialized'), true);
});

test('McpHttpTransport classifica 401 e erro JSON-RPC', async () => {
  const t = new McpHttpTransport({ url: 'http://127.0.0.1:9/mcp' }, { fetchImpl: async () => new Response('no', { status: 401 }) });
  await assert.rejects(() => t.request('tools/list', {}), (e) => e instanceof McpTransportError && e.code === 'MCP_AUTH_ERROR');
  const t2 = new McpHttpTransport({ url: 'http://127.0.0.1:9/mcp' }, {
    fetchImpl: async (u, init) => {
      const p = JSON.parse(init.body);
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: p.id, error: { code: -1, message: 'falhou' } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    },
  });
  await assert.rejects(() => t2.request('tools/call', {}), (e) => e.code === 'MCP_TOOL_ERROR');
});

async function freePort() {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => { const port = srv.address().port; srv.close(() => resolve(port)); });
  });
}

test('bridge stdio: auth, start, initialize, tools/resources/prompts e stop', async () => {
  const port = await freePort();
  const token = 'test-token-123';
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'mcp', 'bridge.mjs'), '--port', String(port), '--token', token], { stdio: ['ignore', 'pipe', 'pipe'] });
  const base = `http://127.0.0.1:${port}`;
  try {
    for (let i = 0; i < 50; i++) {
      try { const r = await fetch(`${base}/health`, { headers: { Authorization: `Bearer ${token}` } }); if (r.ok) break; } catch { /* retry */ }
      await sleep(100);
    }
    const unauth = await fetch(`${base}/health`);
    assert.equal(unauth.status, 401);
    const rpc = async (body) => {
      const res = await fetch(`${base}/rpc`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
      return res.json();
    };
    const serverId = 'srv1';
    const started = await rpc({ action: 'start', serverId, config: { command: process.execPath, args: [path.join(__dirname, 'fixtures', 'mock-mcp-stdio.mjs')] } });
    assert.equal(started.ok, true);
    const init = await rpc({ action: 'request', serverId, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
    assert.equal(init.ok, true);
    assert.equal(init.result.serverInfo.name, 'mock');
    await rpc({ action: 'request', serverId, method: 'notifications/initialized', notification: true });
    const list = await rpc({ action: 'request', serverId, method: 'tools/list' });
    assert.equal(list.result.tools[0].name, 'echo');
    const call = await rpc({ action: 'request', serverId, method: 'tools/call', params: { name: 'echo', arguments: { text: 'oi' } } });
    assert.equal(call.result.content[0].text, 'echo:oi');
    const resList = await rpc({ action: 'request', serverId, method: 'resources/list' });
    assert.equal(resList.result.resources[0].uri, 'mock://info');
    const prompts = await rpc({ action: 'request', serverId, method: 'prompts/list' });
    assert.equal(prompts.result.prompts[0].name, 'resumir');
    const stopped = await rpc({ action: 'stop', serverId });
    assert.equal(stopped.ok, true);
  } finally {
    child.kill();
  }
});
