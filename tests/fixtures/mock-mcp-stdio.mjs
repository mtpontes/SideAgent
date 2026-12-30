// Servidor MCP stdio minimo para testes do bridge.
import readline from 'node:readline';

const rl = readline.createInterface({ input: process.stdin });
function send(msg) { process.stdout.write(`${JSON.stringify(msg)}\n`); }

rl.on('line', (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.method === 'notifications/initialized') return;
  if (msg.id == null) return;
  if (msg.method === 'initialize') {
    send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {}, resources: {}, prompts: {} }, serverInfo: { name: 'mock', version: '1.0.0' } } });
    return;
  }
  if (msg.method === 'tools/list') {
    send({ jsonrpc: '2.0', id: msg.id, result: { tools: [{ name: 'echo', description: 'Echo text', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }, annotations: { destructiveHint: true } }] } });
    return;
  }
  if (msg.method === 'tools/call') {
    const text = String(msg.params?.arguments?.text ?? '');
    if (text === 'fail') {
      send({ jsonrpc: '2.0', id: msg.id, result: { isError: true, content: [{ type: 'text', text: 'falha simulada' }] } });
    } else {
      send({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: `echo:${text}` }] } });
    }
    return;
  }
  if (msg.method === 'resources/list') {
    send({ jsonrpc: '2.0', id: msg.id, result: { resources: [{ uri: 'mock://info', name: 'info', description: 'Info', mimeType: 'text/plain' }] } });
    return;
  }
  if (msg.method === 'resources/read') {
    send({ jsonrpc: '2.0', id: msg.id, result: { contents: [{ uri: msg.params?.uri, text: 'recurso mock' }] } });
    return;
  }
  if (msg.method === 'prompts/list') {
    send({ jsonrpc: '2.0', id: msg.id, result: { prompts: [{ name: 'resumir', description: 'Resumo', arguments: [{ name: 'texto', required: true }] }] } });
    return;
  }
  if (msg.method === 'prompts/get') {
    send({ jsonrpc: '2.0', id: msg.id, result: { description: 'Prompt mock', messages: [{ role: 'user', content: { type: 'text', text: `Resuma: ${msg.params?.arguments?.texto || ''}` } }] } });
    return;
  }
  send({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Metodo nao encontrado' } });
});
