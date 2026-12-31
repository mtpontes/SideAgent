import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILTIN_QUICK_ACTIONS,
  normalizeQuickActionsState,
  resolveQuickActions,
  moveQuickAction,
  toggleQuickActionHidden,
} from '../src/core/quick-actions.js';

test('estado padrao: builtins na ordem definida', () => {
  assert.deepEqual(normalizeQuickActionsState(null).order, BUILTIN_QUICK_ACTIONS.map((a) => a.id));
  assert.deepEqual(normalizeQuickActionsState(null).hidden, []);
  assert.deepEqual(resolveQuickActions(null, []).map((a) => a.label), ['Resumir pagina', 'Extrair links', 'Tirar screenshot']);
});

test('skills com quickAction viram chips; desabilitadas ou sem flag nao', () => {
  const skills = [
    { id: '1', name: 'alpha', enabled: true, quickAction: true },
    { id: '2', name: 'beta', enabled: false, quickAction: true },
    { id: '3', name: 'gamma', enabled: true, quickAction: false },
  ];
  const actions = resolveQuickActions(null, skills);
  assert.deepEqual(actions.map((a) => a.id), ['summarize', 'extract-links', 'screenshot', 'skill:1']);
  assert.equal(actions[3].prompt, 'Use a skill "alpha"');
});

test('hidden oculta builtin e skill; ordem personalizada respeitada', () => {
  const state = { order: ['screenshot', 'summarize', 'extract-links'], hidden: ['extract-links', 'skill:9'] };
  const actions = resolveQuickActions(state, [{ id: '9', name: 'nove', enabled: true, quickAction: true }]);
  assert.deepEqual(actions.map((a) => a.id), ['screenshot', 'summarize']);
});

test('move e toggleHidden', () => {
  const moved = moveQuickAction(null, 'screenshot', 'up');
  assert.deepEqual(moved.order, ['summarize', 'screenshot', 'extract-links']);
  assert.equal(moveQuickAction(null, 'summarize', 'up').order[0], 'summarize');
  const hidden = toggleQuickActionHidden(null, 'summarize');
  assert.deepEqual(hidden.hidden, ['summarize']);
  assert.deepEqual(toggleQuickActionHidden(hidden, 'summarize').hidden, []);
});
