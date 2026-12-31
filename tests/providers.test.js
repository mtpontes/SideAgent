import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGeminiBody, fromGeminiResponse } from '../src/core/gemini.js';
import { listModels as openaiList, chat as openaiChat } from '../src/providers/openai-compatible.js';
import { listModels as anthropicList, chat as anthropicChat } from '../src/providers/anthropic.js';
import { listModels as geminiList, chat as geminiChat } from '../src/providers/gemini.js';
import { listModels as ollamaList, chat as ollamaChat } from '../src/providers/ollama.js';
import { providerFetchJson, getRateLimitInfo, clearRateLimitInfo } from '../src/providers/http.js';

function withFetch(fake, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = fake;
  return Promise.resolve(fn()).finally(() => { globalThis.fetch = original; });
}

function jsonRes(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

test('Gemini: buildGeminiBody converte system, tools, tool_calls e tool results', () => {
  const tools = [{ type: 'function', function: { name: 'click', description: 'Clica', parameters: { type: 'object', properties: { selector: { type: 'string' } }, required: ['selector'] } } }];
  const body = buildGeminiBody([
    { role: 'system', content: 'regras' },
    { role: 'user', content: 'clica' },
    { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'click', arguments: '{"selector":"#a"}' } }] },
    { role: 'tool', tool_call_id: 'c1', content: '{"success":true}' },
    { role: 'assistant', content: 'feito' },
  ], tools, { maxTokens: 100 });
  assert.match(body.system_instruction.parts[0].text, /regras/);
  assert.equal(body.contents[0].role, 'user');
  assert.equal(body.contents[1].role, 'model');
  assert.equal(body.contents[1].parts[0].functionCall.name, 'click');
  assert.equal(body.contents[1].parts[0].functionCall.args.selector, '#a');
  assert.equal(body.contents[2].parts[0].functionResponse.name, 'click');
  assert.equal(body.tools[0].functionDeclarations[0].name, 'click');
  assert.equal(body.generationConfig.maxOutputTokens, 100);
});

test('Gemini: fromGeminiResponse extrai texto e functionCall', () => {
  assert.deepEqual(fromGeminiResponse({ candidates: [{ content: { parts: [{ text: 'ola' }] } }] }), { role: 'assistant', content: 'ola' });
  const msg = fromGeminiResponse({ candidates: [{ content: { parts: [{ text: 'vou ' }, { functionCall: { name: 'click', args: { selector: '#a' } } }] } }] });
  assert.equal(msg.content, 'vou ');
  assert.equal(msg.tool_calls[0].function.name, 'click');
  assert.deepEqual(JSON.parse(msg.tool_calls[0].function.arguments), { selector: '#a' });
});

test('OpenAI-compatible: listModels/chat com Bearer, tools e erro 401', async () => {
  const calls = [];
  await withFetch(async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith('/models')) return jsonRes({ data: [{ id: 'm1' }, { id: 'm2' }] });
    return jsonRes({ choices: [{ message: { role: 'assistant', content: 'ok', tool_calls: [{ id: 'c1', function: { name: 'click', arguments: '{"selector":"#a"}' } }] } }] });
  }, async () => {
    const config = { baseUrl: 'https://api.example.com/v1', apiKey: 'sk-test', headers: { 'X-Custom': '1' }, timeoutMs: 5000 };
    const def = { label: 'OpenAI-compatible' };
    const models = await openaiList(config, def);
    assert.deepEqual(models, ['m1', 'm2']);
    const msg = await openaiChat(config, def, [{ role: 'user', content: 'x' }], 'm1', { tools: [{ type: 'function', function: { name: 'click', description: 'c', parameters: {} } }] });
    assert.equal(msg.content, 'ok');
    assert.equal(msg.tool_calls[0].function.name, 'click');
    assert.equal(calls[0].init.headers.Authorization, 'Bearer sk-test');
    assert.equal(calls[1].init.headers['X-Custom'], '1');
    const body = JSON.parse(calls[1].init.body);
    assert.equal(body.model, 'm1');
    assert.equal(body.tools[0].function.name, 'click');
    assert.equal(body.stream, false);
  });
  await withFetch(async () => jsonRes({ error: { message: 'bad key' } }, 401), async () => {
    await assert.rejects(
      () => openaiList({ baseUrl: 'https://api.example.com/v1', apiKey: 'sk-secret', headers: {}, timeoutMs: 5000 }, { label: 'OpenAI' }),
      (e) => e.code === 'AUTH_ERROR' && !String(e.message).includes('sk-secret'),
    );
  });
});

test('Anthropic/Basalt: headers x-api-key/anthropic-version e conversao', async () => {
  const calls = [];
  await withFetch(async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith('/v1/models')) return jsonRes({ data: [{ id: 'claude-x' }] });
    return jsonRes({ content: [{ type: 'text', text: 'ola' }, { type: 'tool_use', id: 't1', name: 'click', input: { selector: '#a' } }] });
  }, async () => {
    const config = { baseUrl: 'https://api.anthropic.com', apiKey: 'ak-test', headers: { 'anthropic-version': '2023-06-01' }, timeoutMs: 5000 };
    const def = { label: 'Anthropic' };
    assert.deepEqual(await anthropicList(config, def), ['claude-x']);
    const msg = await anthropicChat(config, def, [{ role: 'system', content: 's' }, { role: 'user', content: 'oi' }], 'claude-x', { tools: [] });
    assert.equal(msg.content, 'ola');
    assert.equal(msg.tool_calls[0].function.name, 'click');
    assert.equal(calls[0].init.headers['x-api-key'], 'ak-test');
    assert.equal(calls[0].init.headers['anthropic-version'], '2023-06-01');
    assert.equal(JSON.parse(calls[1].init.body).model, 'claude-x');
  });
});

test('Gemini adapter: listModels/chat com x-goog-api-key no header', async () => {
  const calls = [];
  await withFetch(async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith('/v1beta/models')) return jsonRes({ models: [{ name: 'models/gemini-x', supportedGenerationMethods: ['generateContent'] }, { name: 'models/embed', supportedGenerationMethods: ['embedContent'] }] });
    return jsonRes({ candidates: [{ content: { parts: [{ text: 'oi' }] } }] });
  }, async () => {
    const config = { baseUrl: 'https://generativelanguage.googleapis.com', apiKey: 'gk-test', headers: {}, timeoutMs: 5000 };
    const def = { label: 'Gemini' };
    assert.deepEqual(await geminiList(config, def), ['gemini-x']);
    const msg = await geminiChat(config, def, [{ role: 'user', content: 'oi' }], 'gemini-x', { tools: [] });
    assert.equal(msg.content, 'oi');
    assert.equal(calls[0].init.headers['x-goog-api-key'], 'gk-test');
    assert.equal(calls[1].url.includes('gk-test'), false);
    assert.equal(calls[1].url.endsWith('/v1beta/models/gemini-x:generateContent'), true);
  });
});

test('thinking transiente nao vai no body de OpenAI-compatible nem Ollama', async () => {
  const bodies = [];
  const history = [{ role: 'user', content: 'oi' }, { role: 'assistant', content: 'ok', thinking: 'segredo' }];
  await withFetch(async (url, init) => {
    bodies.push(JSON.parse(init.body));
    if (url.endsWith('/api/chat')) return jsonRes({ message: { role: 'assistant', content: 'ok' } });
    return jsonRes({ choices: [{ message: { role: 'assistant', content: 'ok' } }] });
  }, async () => {
    await openaiChat({ baseUrl: 'https://api.example.com/v1', apiKey: 'k', headers: {}, timeoutMs: 5000 }, { label: 'OpenAI' }, history, 'm', { tools: [] });
    await ollamaChat({ baseUrl: 'http://localhost:11434', apiKey: '', headers: {}, timeoutMs: 5000 }, { label: 'Ollama' }, history, 'm', { tools: [] });
  });
  assert.equal('thinking' in bodies[0].messages[1], false);
  assert.equal('thinking' in bodies[1].messages[1], false);
});

test('HTTP 429 no POST faz retry com rateLimit habilitado e respeita Retry-After', async () => {
  let calls = 0;
  await withFetch(async () => {
    calls++;
    if (calls === 1) return new Response('{}', { status: 429, headers: { 'Retry-After': '0' } });
    return jsonRes({ choices: [{ message: { role: 'assistant', content: 'ok' } }], usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 } });
  }, async () => {
    const config = {
      baseUrl: 'https://api.example.com/v1', apiKey: 'k', headers: {}, timeoutMs: 5000,
      rateLimit: { enabled: true, maxRequests: 20, windowMs: 60000, maxRetries: 2, retryBaseMs: 1, retryMaxMs: 5 },
    };
    const msg = await openaiChat(config, { label: 'OpenAI' }, [{ role: 'user', content: 'oi' }], 'm', { tools: [] });
    assert.equal(msg.content, 'ok');
    assert.deepEqual(msg.usage, { input: 10, output: 2, total: 12 });
  });
  assert.equal(calls, 2);
});

test('16.2: headers de cota ficam em memoria por label, sem header nada aparece', async () => {
  clearRateLimitInfo('TesteCota');
  assert.equal(getRateLimitInfo('TesteCota'), null);
  await withFetch(async () => new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { 'x-ratelimit-remaining-requests': '17', 'x-ratelimit-reset-requests': '60' },
  }), async () => {
    await providerFetchJson({ url: 'https://api.example.com/v1/models', label: 'TesteCota' });
  });
  const info = getRateLimitInfo('TesteCota');
  assert.equal(info.remaining, '17');
  assert.equal(info.reset, '60');
  assert.ok(Number.isFinite(info.at));
  // resposta sem header nao sobrescreve
  await withFetch(async () => jsonRes({ ok: true }), async () => {
    await providerFetchJson({ url: 'https://api.example.com/v1/models', label: 'TesteCota' });
  });
  assert.equal(getRateLimitInfo('TesteCota').remaining, '17');
  clearRateLimitInfo('TesteCota');
  assert.equal(getRateLimitInfo('TesteCota'), null);
});

test('Ollama adapter: /api/tags e /api/chat com tools/options', async () => {
  const calls = [];
  await withFetch(async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith('/api/tags')) return jsonRes({ models: [{ name: 'llama3.1' }] });
    if (url.endsWith('/api/ps')) return jsonRes({ models: [{ name: 'llama3.1', context_length: 4096 }] });
    return jsonRes({ message: { role: 'assistant', content: 'ok' } });
  }, async () => {
    const config = { baseUrl: 'http://localhost:11434', apiKey: '', headers: {}, timeoutMs: 5000 };
    const def = { label: 'Ollama' };
    assert.deepEqual(await ollamaList(config, def), ['llama3.1']);
    const msg = await ollamaChat(config, def, [{ role: 'user', content: 'oi' }], 'llama3.1', { tools: [{ type: 'function', function: { name: 'ping' } }], maxTokens: 64 });
    assert.equal(msg.content, 'ok');
    const chatCall = calls.find((c) => c.url.endsWith('/api/chat'));
    const body = JSON.parse(chatCall.init.body);
    assert.equal(body.tools[0].function.name, 'ping');
    assert.equal(body.options.num_predict, 64);
  });
});
