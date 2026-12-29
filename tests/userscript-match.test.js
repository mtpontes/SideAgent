import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compileMatchRule,
  compileIncludeRule,
  matchUrl,
  createMatcher,
  validateMatch,
  deriveChromeMatchPatterns,
} from '../src/core/userscript-match.js';

test('@match basico: esquema, host wildcard, path e query/hash ignorados', () => {
  const meta = { matches: ['*://*.youtube.com/watch*'] };
  assert.equal(matchUrl('https://www.youtube.com/watch?v=1', meta), true);
  assert.equal(matchUrl('https://youtube.com/watch', meta), true);
  assert.equal(matchUrl('http://m.youtube.com/watch?x=1#frag', meta), true);
  assert.equal(matchUrl('https://youtube.com/other', meta), false);
  assert.equal(matchUrl('ftp://youtube.com/watch', meta), false);
});

test('@match extensoes TM/VM: http*, wildcard no host, .tld, porta', () => {
  const httpStar = { matches: ['http*://example.com/*'] };
  assert.equal(matchUrl('http://example.com/a', httpStar), true);
  assert.equal(matchUrl('https://example.com/a', httpStar), true);

  const wildHost = { matches: ['*://www.google.*/*'] };
  assert.equal(matchUrl('https://www.google.com/', wildHost), true);
  assert.equal(matchUrl('https://www.google.de/x', wildHost), true);
  assert.equal(matchUrl('https://www.google.evil/x', wildHost), true);

  const tld = { matches: ['*://www.example.tld/*'] };
  assert.equal(matchUrl('https://www.example.com/', tld), true);
  assert.equal(matchUrl('https://www.example.co.uk/', tld), true);
  assert.equal(matchUrl('https://www.example.evil/', tld), true);

  const portPattern = { matches: ['http://127.0.0.1:8123/plain.html*'] };
  assert.equal(matchUrl('http://127.0.0.1:8123/plain.html?x=1', portPattern), true);
  assert.equal(matchUrl('http://127.0.0.1:9999/plain.html', portPattern), false);
  const anyPort = { matches: ['http://127.0.0.1/plain.html*'] };
  assert.equal(matchUrl('http://127.0.0.1:8123/plain.html', anyPort), true);
});

test('@match query/hash e path exato', () => {
  const exact = { matches: ['https://example.com/foo'] };
  assert.equal(matchUrl('https://example.com/foo?x=1#h', exact), true);
  assert.equal(matchUrl('https://example.com/foo/bar', exact), false);
  const slash = { matches: ['https://example.com/'] };
  assert.equal(matchUrl('https://example.com/', slash), true);
  assert.equal(matchUrl('https://example.com/x', slash), false);
});

test('@include glob, regex, exato, .tld e URL com ://', () => {
  assert.equal(matchUrl('https://web.telegram.org/a', { includes: ['https://web.telegram.org/*'] }), true);
  assert.equal(matchUrl('http://web.telegram.org/a', { includes: ['https://web.telegram.org/*'] }), false);
  assert.equal(matchUrl('https://x.test/play?x=1', { includes: ['*/play*'] }), true);
  assert.equal(matchUrl('https://x.test/other', { includes: ['*/play*'] }), false);
  assert.equal(matchUrl('https://foo.test/x', { includes: ['/^https:\\/\\/foo\\.test\\//'] }), true);
  assert.equal(matchUrl('https://bar.test/x', { includes: ['/^https:\\/\\/foo\\.test\\//'] }), false);
  assert.equal(matchUrl('https://www.google.com/', { includes: ['https://www.google.com/'] }), true);
  assert.equal(matchUrl('https://www.google.com/x', { includes: ['https://www.google.com/'] }), false);
  assert.equal(matchUrl('https://www.google.co.jp/', { includes: ['https://www.google.tld/'] }), true);
  assert.equal(matchUrl('https://example.com/?http://tmnk.net/', { includes: ['*://tmnk.net/*'] }), false);
  assert.equal(matchUrl('https://tmnk.net/x', { includes: ['*://tmnk.net/*'] }), true);
  assert.equal(matchUrl('https://x.test/a#frag', { includes: ['https://x.test/a'] }), true);
});

test('precedencia: exclude > matches > includes > tudo', () => {
  const both = {
    matches: ['https://a.test/*'],
    includes: ['https://b.test/*'],
  };
  assert.equal(matchUrl('https://a.test/x', both), true);
  assert.equal(matchUrl('https://b.test/x', both), false);

  const excluded = {
    matches: ['https://a.test/*'],
    excludes: ['https://a.test/admin*'],
  };
  assert.equal(matchUrl('https://a.test/page', excluded), true);
  assert.equal(matchUrl('https://a.test/admin/1', excluded), false);

  const includeExclude = {
    includes: ['https://a.test/*'],
    excludeMatches: ['https://a.test/private*'],
  };
  assert.equal(matchUrl('https://a.test/page', includeExclude), true);
  assert.equal(matchUrl('https://a.test/private', includeExclude), false);

  const noRules = {};
  assert.equal(matchUrl('https://anything.test/', noRules), true);
  const onlyExclude = { excludes: ['https://bad.test/*'] };
  assert.equal(matchUrl('https://ok.test/', onlyExclude), true);
  assert.equal(matchUrl('https://bad.test/x', onlyExclude), false);
});

test('createMatcher reutiliza regras compiladas', () => {
  const matcher = createMatcher({ matches: ['https://a.test/*'], excludes: ['https://a.test/x'] });
  assert.equal(matcher.test('https://a.test/y'), true);
  assert.equal(matcher.test('https://a.test/x'), false);
});

test('regras invalidas retornam erro e validateMatch reporta warnings', () => {
  assert.equal(typeof compileMatchRule('sem-esquema').error, 'string');
  assert.equal(typeof compileIncludeRule('/[invalido/').error, 'string');
  const res = validateMatch({
    matches: ['sem-esquema', 'https://ok.test/*'],
    includes: ['/[invalido/'],
    excludes: [],
    excludeMatches: [],
  });
  assert.equal(res.valid, false);
  assert.equal(res.warnings.length, 2);
});

test('deriveChromeMatchPatterns', () => {
  assert.deepEqual(deriveChromeMatchPatterns({
    matches: ['*://*.youtube.com/*', 'https://youtu.be/*'],
  }), {
    patterns: ['*://*.youtube.com/*', 'https://youtu.be/*'],
    needsRuntimeCheck: false,
  });

  assert.deepEqual(deriveChromeMatchPatterns({
    matches: ['*://*.youtube.com/*'],
    excludes: ['*://*.youtube.com/live_chat*'],
  }), {
    patterns: ['*://*.youtube.com/*'],
    needsRuntimeCheck: true,
  });

  assert.deepEqual(deriveChromeMatchPatterns({
    matches: ['http*://example.com/*'],
  }), {
    patterns: ['<all_urls>'],
    needsRuntimeCheck: true,
  });

  assert.deepEqual(deriveChromeMatchPatterns({
    includes: ['https://example.com/*'],
  }), {
    patterns: ['<all_urls>'],
    needsRuntimeCheck: true,
  });

  assert.deepEqual(deriveChromeMatchPatterns({}), {
    patterns: ['<all_urls>'],
    needsRuntimeCheck: false,
  });

  assert.deepEqual(deriveChromeMatchPatterns({
    matches: ['*://www.google.tld/*'],
  }), {
    patterns: ['<all_urls>'],
    needsRuntimeCheck: true,
  });
});
