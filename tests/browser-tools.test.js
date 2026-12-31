import test from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS, SYSTEM_PROMPT } from '../src/core/tools.js';
import { isHighRiskToolCall } from '../src/sidebar/agent.js';

const tool = (name) => TOOLS.find((t) => t.function.name === name);

test('tools de pagina incluem as novas tools de interacao essencial', () => {
  for (const name of ['wait_for', 'hover', 'press_key', 'scroll', 'select_option', 'extract_links', 'extract_table']) {
    assert.ok(tool(name), `tool ausente: ${name}`);
  }
});

test('tools existentes mantem compatibilidade e ganharam parametros opcionais', () => {
  const ctx = tool('get_page_context').function.parameters.properties;
  assert.ok(ctx.selector && ctx.include_html && ctx.max_chars);
  const exec = tool('execute_script').function.parameters;
  assert.deepEqual(exec.required, ['code']);
  assert.ok(exec.properties.timeout_ms);
  assert.ok(exec.properties.target);
  assert.match(tool('undo_last_action').function.description, /com target/);
  const type = tool('type').function.parameters;
  assert.ok(type.properties.clear);
  assert.ok(tool('screenshot').function.parameters.properties.format);
  assert.ok(tool('get_selected_elements').function.parameters.properties.number);
});

test('confirmacao por categoria para as novas tools', () => {
  const call = (name, args = {}) => ({ function: { name, arguments: JSON.stringify(args) } });
  assert.equal(isHighRiskToolCall(call('select_option', { selector: '#s', value: 'a' })), true);
  assert.equal(isHighRiskToolCall(call('press_key', { key: 'Enter' })), true);
  assert.equal(isHighRiskToolCall(call('press_key', { key: 'NumpadEnter' })), true);
  assert.equal(isHighRiskToolCall(call('press_key', { key: 'Escape' })), false);
  assert.equal(isHighRiskToolCall(call('press_key', { key: 'ArrowDown' })), false);
  for (const name of ['hover', 'scroll', 'wait_for', 'extract_links', 'extract_table', 'extract_text', 'get_selected_elements']) {
    assert.equal(isHighRiskToolCall(call(name, { selector: '#x', key: 'Enter' })), false, name);
  }
  assert.equal(isHighRiskToolCall(call('click', { selector: '#x' })), true);
  assert.equal(isHighRiskToolCall(call('type', { selector: '#x', text: 'a', submit: true })), true);
  assert.equal(isHighRiskToolCall(call('type', { selector: '#x', text: 'a' })), false);
});

test('SYSTEM_PROMPT orienta o uso das tools novas e trata dados como nao-confiaveis', () => {
  for (const name of ['wait_for', 'hover', 'press_key', 'select_option', 'extract_links', 'extract_table', 'get_page_context']) {
    assert.match(SYSTEM_PROMPT, new RegExp(name));
  }
  assert.match(SYSTEM_PROMPT, /nao-confiaveis/i);
});
