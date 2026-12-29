import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveUpdateUrls, resolveUrl } from '../src/core/userscript-update.js';

test('resolveUpdateUrls usa updateURL/downloadURL/lastInstallURL e none', () => {
  const base = 'https://greasyfork.org/scripts/1/x.user.js';
  assert.deepEqual(resolveUpdateUrls({ version: '1.0' }, base), {
    updateURL: base,
    downloadURL: base,
  });
  assert.deepEqual(resolveUpdateUrls({
    version: '1.0',
    updateURL: 'https://up.test/meta',
    downloadURL: 'https://dl.test/code.user.js',
  }, base), {
    updateURL: 'https://up.test/meta',
    downloadURL: 'https://dl.test/code.user.js',
  });
  assert.deepEqual(resolveUpdateUrls({
    version: '1.0',
    updateURL: 'https://up.test/meta',
  }, base), {
    updateURL: 'https://up.test/meta',
    downloadURL: base,
  });
  assert.equal(resolveUpdateUrls({ version: '1.0', updateURL: 'none' }, base), null);
  assert.equal(resolveUpdateUrls({ version: '1.0', downloadURL: 'none' }, base), null);
  assert.equal(resolveUpdateUrls({}, base), null);
  assert.equal(resolveUpdateUrls({ version: '1.0' }, null), null);
  assert.equal(resolveUpdateUrls({ version: '1.0', updateURL: 'rel/meta' }, 'https://a.test/dir/x.user.js').updateURL, 'https://a.test/dir/rel/meta');
});

test('resolveUrl resolve relativo e invalido', () => {
  assert.equal(resolveUrl('lib.js', 'https://cdn.test/a/b.js'), 'https://cdn.test/a/lib.js');
  assert.equal(resolveUrl('https://x.test/a', null), 'https://x.test/a');
  assert.equal(resolveUrl('', null), null);
  assert.equal(resolveUrl('http://[invalido', null), null);
});
