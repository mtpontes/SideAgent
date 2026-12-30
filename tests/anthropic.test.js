import test from 'node:test';
import assert from 'node:assert/strict';
import {
  toAnthropicTools,
  toAnthropicMessages,
  fromAnthropicResponse,
} from '../src/core/anthropic.js';

test('toAnthropicTools converte tools do formato OpenAI para Anthropic', () => {
  const tools = [{
    type: 'function',
    function: {
      name: 'click',
      description: 'Clica em algo',
      parameters: { type: 'object', properties: { selector: { type: 'string' } } },
    },
  }];

  assert.deepEqual(toAnthropicTools(tools), [{
    name: 'click',
    description: 'Clica em algo',
    input_schema: { type: 'object', properties: { selector: { type: 'string' } } },
  }]);
});

test('toAnthropicMessages agrega system, converte assistant com tool_calls e agrupa tool_results', () => {
  const messages = [
    { role: 'system', content: 'regra 1' },
    { role: 'user', content: 'ola' },
    { role: 'system', content: 'regra 2' },
    {
      role: 'assistant',
      content: 'vou clicar',
      tool_calls: [{
        id: 'call_1',
        type: 'function',
        function: { name: 'click', arguments: '{"selector":"#a"}' },
      }],
    },
    { role: 'tool', tool_call_id: 'call_1', content: '{"success":true}' },
    { role: 'tool', tool_call_id: 'call_2', content: '{"success":false}' },
    { role: 'assistant', content: 'fim' },
  ];

  const { system, messages: out } = toAnthropicMessages(messages);

  assert.equal(system, 'regra 1\nregra 2');
  assert.deepEqual(out, [
    { role: 'user', content: 'ola' },
    {
      role: 'assistant',
      content: [
        { type: 'text', text: 'vou clicar' },
        { type: 'tool_use', id: 'call_1', name: 'click', input: { selector: '#a' } },
      ],
    },
    {
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: 'call_1', content: '{"success":true}' },
        { type: 'tool_result', tool_use_id: 'call_2', content: '{"success":false}' },
      ],
    },
    { role: 'assistant', content: [{ type: 'text', text: 'fim' }] },
  ]);
});

test('toAnthropicMessages nao mescla tool_result com user message comum seguinte', () => {
  const { messages: out } = toAnthropicMessages([
    { role: 'tool', tool_call_id: 'call_1', content: 'ok' },
    { role: 'user', content: 'proximo' },
  ]);

  assert.equal(out.length, 2);
  assert.equal(out[0].role, 'user');
  assert.equal(out[1].content, 'proximo');
});

test('fromAnthropicResponse normaliza texto, tool_use e preserva thinking', () => {
  const msg = fromAnthropicResponse({
    content: [
      { type: 'thinking', thinking: 'segredo' },
      { type: 'text', text: 'vou ' },
      { type: 'text', text: 'clicar' },
      { type: 'tool_use', id: 'toolu_1', name: 'click', input: { selector: '#b' } },
    ],
  });

  assert.deepEqual(msg, {
    role: 'assistant',
    content: 'vou clicar',
    thinking: 'segredo',
    tool_calls: [{
      id: 'toolu_1',
      type: 'function',
      function: { name: 'click', arguments: '{"selector":"#b"}' },
    }],
  });
});

test('toAnthropicMessages reemite thinking antes do texto', () => {
  const { messages } = toAnthropicMessages([{ role: 'assistant', content: 'oi', thinking: 'pensando' }]);
  assert.deepEqual(messages[0].content, [
    { type: 'thinking', thinking: 'pensando' },
    { type: 'text', text: 'oi' },
  ]);
});
