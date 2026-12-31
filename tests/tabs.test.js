import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeTab, isWebUrl, parseTabId } from '../src/core/tabs.js';

test('summarizeTab: campos estaveis e defaults', () => {
  assert.deepEqual(summarizeTab({ id: 3, title: 'A', url: 'https://x/', active: true, index: 1, windowId: 2, status: 'complete' }), { id: 3, title: 'A', url: 'https://x/', active: true, index: 1, windowId: 2, status: 'complete' });
  assert.deepEqual(summarizeTab({}), { id: null, title: '', url: '', active: false, index: null, windowId: null, status: '' });
  assert.equal(summarizeTab(null), null);
});

test('isWebUrl: so http/https', () => {
  assert.equal(isWebUrl('https://example.com'), true);
  assert.equal(isWebUrl('http://localhost:3000'), true);
  assert.equal(isWebUrl('chrome://extensions'), false);
  assert.equal(isWebUrl('file:///tmp'), false);
  assert.equal(isWebUrl(''), false);
});

test('parseTabId: inteiro positivo apenas', () => {
  assert.equal(parseTabId(5), 5);
  assert.equal(parseTabId('7'), 7);
  assert.equal(parseTabId(0), null);
  assert.equal(parseTabId(-1), null);
  assert.equal(parseTabId('x'), null);
});
