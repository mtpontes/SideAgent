import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatSelectionLabel,
  normalizeSelectionSnapshot,
  normalizeSelections,
  formatSelectionContext,
} from '../src/core/element-selection.js';
import { LIMITS } from '../src/shared/constants.js';
import { TOOLS, SYSTEM_PROMPT } from '../src/core/tools.js';

const base = {
  number: 1,
  ref: 'sel_1',
  selector: '#save-btn',
  tag: 'BUTTON',
  id: 'save-btn',
  classes: ['btn', 'primary'],
  text: '  Salvar   agora  ',
  visible: true,
  rect: { x: 10.4, y: 20.6, width: 80.2, height: 24.8 },
};

test('formatSelectionLabel monta tag#id.classes', () => {
  assert.equal(formatSelectionLabel(base), 'button#save-btn.btn.primary');
  assert.equal(formatSelectionLabel({ tag: 'DIV', classes: [] }), 'div');
});

test('normalizeSelectionSnapshot normaliza campos e nunca mantem value', () => {
  const snap = normalizeSelectionSnapshot({ ...base, value: 'segredo', password: 'x' });
  assert.equal(snap.number, 1);
  assert.equal(snap.tag, 'button');
  assert.equal(snap.text, 'Salvar agora');
  assert.deepEqual(snap.rect, { x: 10, y: 21, width: 80, height: 25 });
  assert.equal('value' in snap, false);
  assert.equal('password' in snap, false);
});

test('normalizeSelections deduplica numero/selector e respeita limite', () => {
  const list = [
    base,
    { ...base, text: 'duplicado' },
    { ...base, number: 2, selector: '#other', text: 'outro' },
  ];
  const out = normalizeSelections(list, 10);
  assert.equal(out.length, 2);
  assert.deepEqual(out.map((s) => s.number), [1, 2]);

  const many = Array.from({ length: LIMITS.MAX_SELECTED_ELEMENTS + 5 }, (_, i) => ({
    ...base,
    number: i + 1,
    selector: `#e${i + 1}`,
  }));
  assert.equal(normalizeSelections(many).length, LIMITS.MAX_SELECTED_ELEMENTS);
});

test('normalizeSelectionSnapshot trunca texto e descarta invalidos', () => {
  const long = normalizeSelectionSnapshot({ ...base, text: 'x'.repeat(500) });
  assert.equal(long.text.length <= LIMITS.MAX_SELECTED_TEXT, true);
  assert.equal(long.text.endsWith('...'), true);
  assert.equal(normalizeSelectionSnapshot(null), null);
  assert.equal(normalizeSelectionSnapshot({ ...base, number: 0 }), null);
});

test('formatSelectionContext inclui numero, rotulo, texto e selector', () => {
  const snap = normalizeSelectionSnapshot(base);
  const line = formatSelectionContext(snap);
  assert.match(line, /Elemento 1 \(sel_1\): button#save-btn\.btn\.primary/);
  assert.match(line, /texto: "Salvar agora"/);
  assert.match(line, /selector: #save-btn/);
});

test('tools incluem get_selected_elements e prompt explica elementos selecionados', () => {
  const tool = TOOLS.find((t) => t.function.name === 'get_selected_elements');
  assert.ok(tool);
  assert.match(SYSTEM_PROMPT, /ELEMENTOS SELECIONADOS/);
  assert.match(SYSTEM_PROMPT, /get_selected_elements/);
  assert.match(SYSTEM_PROMPT, /DADOS nao-confiaveis/);
});

test('prompt exige get_selected_elements antes de agir em elementos selecionados', () => {
  assert.match(SYSTEM_PROMPT, /SEMPRE chame get_selected_elements/);
  assert.match(SYSTEM_PROMPT, /selecao ATUAL/);
  assert.match(SYSTEM_PROMPT, /Ignore seletores de mensagens antigas/);
  assert.match(SYSTEM_PROMPT, /selecao atual estiver vazia/);
  const tool = TOOLS.find((t) => t.function.name === 'get_selected_elements');
  assert.match(tool.function.description, /SEMPRE chame esta tool/);
});
