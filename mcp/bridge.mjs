#!/usr/bin/env node
// Sidecar local do SideAgent MCP: ponte HTTP localhost <-> servidores MCP stdio.
// Node >= 22, sem dependencias externas. Bind apenas localhost + token obrigatorio.
import http from 'node:http';
import { spawn } from 'node:child_process';

const args = process.argv.slice(2);
function argValue(name, fallback = '') {
  const idx = args.indexOf(name);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
}
const PORT = Number(argValue('--port', process.env.SIDEAGENT_MCP_PORT || 8765));
const HOST = argValue('--host', '127.0.0.1');
const TOKEN = argValue('--token', process.env.SIDEAGENT_MCP_TOKEN || '');
if (!TOKEN) {
  console.error('Uso: node mcp/bridge.mjs --port 8765 --token <token>');
  console.error('Token obrigatorio (--token ou SIDEAGENT_MCP_TOKEN).');
  process.exit(2);
}
if (HOST !== '127.0.0.1' && HOST !== 'localhost' && HOST !== '::1') {
  console.error('Por seguranca o bridge so pode fazer bind em localhost.');
  process.exit(2);
}

const processes = new Map();
const sseClients = new Set();
let nextId = 1;
const MAX_BODY = 1024 * 1024;

function broadcast(serverId, message) {
  const payload = `data: ${JSON.stringify({ serverId, message })}\n\n`;
  for (const res of sseClients) {
    try { res.write(payload); } catch { /* ignore */ }
  }
}

function writeCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
}

function authOk(req, url) {
  const auth = String(req.headers.authorization || '');
  if (auth === `Bearer ${TOKEN}`) return true;
  if (url.searchParams.get('token') === TOKEN) return true;
  return false;
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  writeCors(res);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function handleChildMessage(serverId, msg, proc) {
  if (!msg || msg.jsonrpc !== '2.0') return;
  if (msg.id != null && proc.pending.has(msg.id)) {
    const pending = proc.pending.get(msg.id);
    proc.pending.delete(msg.id);
    clearTimeout(pending.timer);
    if (msg.error) pending.reject(Object.assign(new Error(msg.error.message || 'Erro MCP'), { data: msg.error }));
    else pending.resolve(msg.result);
    return;
  }
  if (msg.method && msg.id == null) {
    broadcast(serverId, msg);
    return;
  }
  if (msg.method && msg.id != null) {
    // servidor pediu algo ao cliente (sampling/roots/etc): nao suportado na v1
    proc.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Metodo nao suportado pelo SideAgent bridge' } })}\n`);
  }
}

function killProcess(serverId) {
  const proc = processes.get(serverId);
  if (!proc) return false;
  processes.delete(serverId);
  for (const p of proc.pending.values()) {
    clearTimeout(p.timer);
    p.reject(new Error('Servidor MCP encerrado'));
  }
  proc.pending.clear();
  try { proc.child.kill(); } catch { /* ignore */ }
  return true;
}

function startProcess(serverId, config) {
  if (processes.has(serverId)) return { pid: processes.get(serverId).child.pid };
  const command = String(config?.command || '').trim();
  if (!command) throw new Error('command obrigatorio para servidor stdio');
  const spawnArgs = Array.isArray(config?.args) ? config.args.map(String) : [];
  const env = { ...process.env, ...(config?.env && typeof config.env === 'object' ? config.env : {}) };
  const cwd = config?.cwd ? String(config.cwd) : undefined;
  const child = spawn(command, spawnArgs, {
    stdio: ['pipe', 'pipe', 'pipe'],
    env,
    cwd,
    shell: false,
    windowsHide: true,
  });
  const proc = { child, buffer: '', stderr: '', pending: new Map() };
  processes.set(serverId, proc);
  child.stdout.setEncoding('utf-8');
  child.stdout.on('data', (chunk) => {
    proc.buffer += chunk;
    let nl;
    while ((nl = proc.buffer.indexOf('\n')) >= 0) {
      const line = proc.buffer.slice(0, nl).trim();
      proc.buffer = proc.buffer.slice(nl + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        handleChildMessage(serverId, msg, proc);
      } catch { /* ignora linha invalida */ }
    }
  });
  child.stderr.setEncoding('utf-8');
  child.stderr.on('data', (chunk) => {
    proc.stderr = (proc.stderr + chunk).slice(-2000);
  });
  child.on('error', (err) => {
    broadcast(serverId, { jsonrpc: '2.0', method: 'notifications/sideagent/error', params: { error: String(err?.message || err) } });
  });
  child.on('exit', (code, signal) => {
    if (processes.get(serverId) === proc) processes.delete(serverId);
    for (const p of proc.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new Error(`Servidor MCP stdio encerrou (code=${code}, signal=${signal})`));
    }
    proc.pending.clear();
    broadcast(serverId, { jsonrpc: '2.0', method: 'notifications/sideagent/exit', params: { code, signal, stderr: proc.stderr } });
  });
  return { pid: child.pid };
}

function rpcCall(serverId, method, params, { notification = false, timeoutMs = 30000 } = {}) {
  const proc = processes.get(serverId);
  if (!proc) return Promise.reject(new Error('Servidor stdio nao iniciado'));
  const id = nextId++;
  const payload = { jsonrpc: '2.0', method, params: params || {} };
  if (!notification) payload.id = id;
  const line = `${JSON.stringify(payload)}\n`;
  if (notification) {
    proc.child.stdin.write(line);
    return Promise.resolve(null);
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      proc.pending.delete(id);
      reject(new Error(`Timeout MCP stdio (${timeoutMs}ms)`));
    }, timeoutMs);
    proc.pending.set(id, { resolve, reject, timer });
    proc.child.stdin.write(line);
  });
}

async function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) { reject(new Error('Body muito grande')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  writeCors(res);
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  if (!authOk(req, url)) { sendJson(res, 401, { ok: false, error: 'Token invalido' }); return; }

  if (req.method === 'GET' && url.pathname === '/health') {
    sendJson(res, 200, { ok: true, service: 'sideagent-mcp-bridge', running: processes.size });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write(': connected\n\n');
    sseClients.add(res);
    const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* ignore */ } }, 20000);
    req.on('close', () => { clearInterval(ping); sseClients.delete(res); });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/rpc') {
    try {
      const raw = await readBody(req);
      const msg = raw ? JSON.parse(raw) : {};
      const action = String(msg.action || '');
      if (action === 'start') {
        const out = startProcess(String(msg.serverId || ''), msg.config || {});
        sendJson(res, 200, { ok: true, ...out });
        return;
      }
      if (action === 'request') {
        try {
          const result = await rpcCall(String(msg.serverId || ''), String(msg.method || ''), msg.params || {}, {
            notification: msg.notification === true,
            timeoutMs: Number(msg.timeoutMs) || 30000,
          });
          sendJson(res, 200, { ok: true, result: result ?? null });
        } catch (e) {
          sendJson(res, 200, { ok: false, error: String(e?.message || e), data: e?.data || null });
        }
        return;
      }
      if (action === 'stop') {
        const stopped = killProcess(String(msg.serverId || ''));
        sendJson(res, 200, { ok: true, stopped });
        return;
      }
      if (action === 'status') {
        sendJson(res, 200, { ok: true, running: [...processes.entries()].map(([id, p]) => ({ serverId: id, pid: p.child.pid })) });
        return;
      }
      sendJson(res, 400, { ok: false, error: `Acao desconhecida: ${action}` });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: String(e?.message || e) });
    }
    return;
  }
  sendJson(res, 404, { ok: false, error: 'Nao encontrado' });
});

server.listen(PORT, HOST, () => {
  console.error(`SideAgent MCP bridge ouvindo em http://${HOST}:${PORT}`);
});

function shutdown() {
  for (const id of [...processes.keys()]) killProcess(id);
  for (const res of sseClients) { try { res.end(); } catch { /* ignore */ } }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
