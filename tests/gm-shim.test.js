import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {
  encodeGmValue,
  decodeGmValue,
  resolveGrants,
  generateShim,
  buildScriptBundle,
  concatRequires,
} from '../src/core/gm-shim.js';

function makeTransport(responder) {
  const calls = [];
  const handlers = [];
  return {
    calls,
    handlers,
    send(req) {
      calls.push(req);
      const res = responder ? responder(req) : undefined;
      return res instanceof Promise ? res : Promise.resolve(res);
    },
    onMessage(handler) {
      handlers.push(handler);
    },
    emit(msg) {
      for (const handler of handlers.slice()) handler(msg);
    },
  };
}

function makeDocument() {
  const makeEl = (tag) => ({
    tagName: String(tag).toUpperCase(),
    attrs: {},
    children: [],
    textContent: '',
    setAttribute(k, v) { this.attrs[k] = String(v); },
    appendChild(child) { this.children.push(child); return child; },
  });
  const head = makeEl('head');
  const body = makeEl('body');
  const documentElement = makeEl('html');
  return {
    head,
    body,
    documentElement,
    createElement: makeEl,
  };
}

function runBundle(bundle, { transport = makeTransport(), document = makeDocument(), logs = [] } = {}) {
  const sandbox = {
    console: { log: (...args) => logs.push(args), error: (...args) => logs.push(['error', ...args]) },
    document,
    atob: globalThis.atob,
    TextDecoder: globalThis.TextDecoder,
    Uint8Array,
    __sideagentTransport: transport,
  };
  vm.createContext(sandbox);
  vm.runInContext('globalThis.window = globalThis;', sandbox);
  vm.runInContext(bundle, sandbox);
  return { sandbox, transport, document, logs };
}

const WAIT = () => new Promise((resolve) => setTimeout(resolve, 0));
const plain = (value) => JSON.parse(JSON.stringify(value));

test('encodeGmValue/decodeGmValue preservam tipos e tratam null/undefined como remocao', () => {
  assert.equal(encodeGmValue(null), null);
  assert.equal(encodeGmValue(undefined), null);
  assert.equal(decodeGmValue(null), undefined);

  for (const value of ['texto', '', 0, -12.5, true, false, { a: 1, b: [2, 'x'] }]) {
    assert.deepEqual(decodeGmValue(encodeGmValue(value)), value);
  }
  assert.equal(decodeGmValue('x-invalido'), '-invalido');
  assert.deepEqual(plain(decodeGmValue(encodeGmValue({ a: 1 }))), { a: 1 });
});

test('resolveGrants mapeia GM_/GM.* aliases, none e unsupported', () => {
  const res = resolveGrants(['GM_getValue', 'GM.setValue', 'GM.xmlHttpRequest', 'unsafeWindow', 'window.close', 'GM_cookie', 'GM.info']);
  assert.equal(res.none, false);
  assert.equal(res.apis.some((a) => a.canon === 'GM_getValue'), true);
  assert.equal(res.apis.some((a) => a.canon === 'GM_setValue'), true);
  assert.equal(res.apis.some((a) => a.canon === 'GM_xmlhttpRequest'), true);
  assert.equal(res.dotMap.getValue, 'GM_getValue');
  assert.equal(res.dotMap.setValue, 'GM_setValue');
  assert.equal(res.dotMap.xmlHttpRequest, 'GM_xmlhttpRequest');
  assert.equal(res.unsafeWindow, true);
  assert.equal(res.windowClose, true);
  assert.equal(res.windowFocus, false);
  assert.deepEqual(res.unsupported, ['GM_cookie']);

  const none = resolveGrants(['none', 'GM_getValue', 'unsafeWindow']);
  assert.equal(none.none, true);
  assert.deepEqual(none.apis, []);
  assert.equal(none.unsafeWindow, false);
  assert.equal(none.windowClose, false);

  const empty = resolveGrants();
  assert.equal(empty.none, false);
  assert.deepEqual(empty.apis, []);
});

test('bundle: grants filtram APIs, GM_info, snapshot sincrono e unsafeWindow/MAIN', () => {
  const meta = {
    name: 'Teste',
    namespace: 'ns',
    version: '1.0.0',
    description: 'desc',
    author: 'eu',
    grants: ['GM_getValue', 'GM.setValue', 'GM_getValues', 'GM_listValues', 'GM_addValueChangeListener', 'unsafeWindow'],
    matches: ['*://*.example.com/*'],
    includes: ['https://x.test/*'],
    excludes: ['https://x.test/a'],
    excludeMatches: [],
    connects: ['example.com'],
    requires: ['https://cdn.example.com/lib.js'],
    resources: { logo: 'https://example.com/l.png' },
    runAt: 'document-start',
    options: { run_at: 'document-start' },
    i18n: { name: { en: 'Test EN' } },
  };
  const bundle = buildScriptBundle({
    meta,
    scriptId: 'id-1',
    token: 'tok-1',
    values: { str: 'hi', num: 42, bool: true, obj: { a: [1, 2] } },
    world: 'MAIN',
    metaStr: '// ==UserScript==\n// ==/UserScript==',
    extensionVersion: '0.9.9',
    userCode: `
      const events = [];
      const id = GM_addValueChangeListener('x', () => {});
      globalThis.__result = {
        val: GM_getValue('str'),
        missing: GM_getValue('missing', 'def'),
        infoName: GM_info.script.name,
        infoHandler: GM_info.scriptHandler,
        infoVersion: GM_info.version,
        infoMetaStr: GM_info.scriptMetaStr,
        infoMatches: GM_info.script.matches,
        infoResources: GM_info.script.resources,
        sandboxMode: GM_info.sandboxMode,
        infoInGM: GM.info === GM_info,
        unsafe: unsafeWindow === window,
        dotGet: typeof GM.getValue,
        dotSet: typeof GM.setValue,
        dotDelete: typeof GM.deleteValue,
        bareDelete: typeof GM_deleteValue,
        list: GM_listValues().sort().join(','),
        getValuesArr: GM_getValues(['str', 'num', 'nope']),
        getValuesDefaults: GM_getValues({ str: 'x', def: 7 }),
        num: GM_getValue('num'),
        bool: GM_getValue('bool'),
        obj: GM_getValue('obj'),
        listenerIdType: typeof id,
      };
    `,
  });

  const { sandbox, transport } = runBundle(bundle);
  const res = sandbox.__result;
  assert.equal(res.val, 'hi');
  assert.equal(res.missing, 'def');
  assert.equal(res.infoName, 'Teste');
  assert.equal(res.infoHandler, 'SideAgent');
  assert.equal(res.infoVersion, '0.9.9');
  assert.equal(res.infoMetaStr.includes('==UserScript=='), true);
  assert.deepEqual(plain(res.infoMatches), ['*://*.example.com/*']);
  assert.deepEqual(plain(res.infoResources), [{ name: 'logo', url: 'https://example.com/l.png' }]);
  assert.equal(res.sandboxMode, 'raw');
  assert.equal(res.infoInGM, true);
  assert.equal(res.unsafe, true);
  assert.equal(res.dotGet, 'function');
  assert.equal(res.dotSet, 'function');
  assert.equal(res.dotDelete, 'undefined');
  assert.equal(res.bareDelete, 'undefined');
  assert.equal(res.list, 'bool,num,obj,str');
  assert.deepEqual(plain(res.getValuesArr), { str: 'hi', num: 42 });
  assert.deepEqual(plain(res.getValuesDefaults), { str: 'hi', def: 7 });
  assert.equal(res.num, 42);
  assert.equal(res.bool, true);
  assert.deepEqual(plain(res.obj), { a: [1, 2] });
  assert.equal(res.listenerIdType, 'string');
  assert.equal(transport.calls.length, 0);
});

test('storage writes: GM_ sincrono + GM.* Promise, listeners locais e remotos', async () => {
  const transport = makeTransport(() => Promise.resolve());
  const bundle = buildScriptBundle({
    meta: { name: 'S', grants: ['GM_getValue', 'GM_setValue', 'GM_deleteValue', 'GM_addValueChangeListener', 'GM.removeValueChangeListener'] },
    scriptId: 'sid',
    token: 'tkn',
    values: { k: 'v1' },
    userCode: `
      const events = [];
      const id = GM_addValueChangeListener('k', (key, oldVal, newVal, remote) => {
        events.push({ key, oldVal, newVal, remote });
      });
      GM_setValue('k', 'v2');
      const afterSet = GM_getValue('k');
      globalThis.__p = GM.setValue('k', { a: 1 }).then(() => {
        globalThis.__pDone = true;
      });
      globalThis.__objPromise = GM.getValue('k').then((v) => { globalThis.__objRead = v; });
      GM_deleteValue('k');
      globalThis.__afterDelete = GM_getValue('k', 'fallback');
      globalThis.__events = events;
      globalThis.__listenerId = id;
      globalThis.__removeListener = (lid) => GM_removeValueChangeListener(lid);
      globalThis.__setValue = (key, value) => GM_setValue(key, value);
    `,
  });
  const { sandbox, transport: t } = runBundle(bundle, { transport });
  assert.equal(sandbox.__afterDelete, 'fallback');
  await sandbox.__p;
  await sandbox.__objPromise;
  await WAIT();
  assert.equal(sandbox.__pDone, true);
  assert.deepEqual(plain(sandbox.__objRead), { a: 1 });
  assert.equal(t.calls.length, 3);
  assert.deepEqual(plain(t.calls.map((c) => c.method)), ['values.set', 'values.set', 'values.set']);
  assert.equal(t.calls[0].scriptId, 'sid');
  assert.equal(t.calls[0].token, 'tkn');
  assert.equal(t.calls[0].args.key, 'k');
  assert.equal(t.calls[0].args.value, 'sv2');
  assert.equal(t.calls[1].args.value, 'o{"a":1}');
  assert.equal(t.calls[2].args.value, null);
  assert.deepEqual(plain(sandbox.__events), [
    { key: 'k', oldVal: 'v1', newVal: 'v2', remote: false },
    { key: 'k', oldVal: 'v2', newVal: { a: 1 }, remote: false },
    { key: 'k', oldVal: { a: 1 }, remote: false },
  ]);

  t.emit({ type: 'values', values: { k: 'sremote' } });
  assert.equal(sandbox.__events.at(-1).remote, true);
  assert.equal(sandbox.__events.at(-1).newVal, 'remote');
  t.emit({ type: 'values', values: { k: null } });
  assert.equal(sandbox.__events.at(-1).newVal, undefined);
  const countBefore = sandbox.__events.length;
  sandbox.__removeListener(sandbox.__listenerId);
  sandbox.__setValue('k', 'x');
  assert.equal(sandbox.__events.length, countBefore);
});

test('RPC: xhr, menu, tab, clipboard, notification, download e callbacks', async () => {
  const transport = makeTransport((req) => {
    if (req.method === 'tab.open') return Promise.resolve({ tabId: 77 });
    return Promise.resolve(undefined);
  });
  const bundle = buildScriptBundle({
    meta: {
      name: 'RPC',
      grants: [
        'GM_xmlhttpRequest', 'GM_download', 'GM_openInTab', 'GM_setClipboard',
        'GM_registerMenuCommand', 'GM_unregisterMenuCommand', 'GM_notification',
      ],
    },
    scriptId: 'sid2',
    token: 'tok2',
    userCode: `
      const events = [];
      const req = GM_xmlhttpRequest({
        method: 'GET', url: 'https://example.com/x', headers: { a: 'b' }, context: { x: 1 },
        onload: (d) => events.push(['xhr-load', d]),
        onerror: (e) => events.push(['xhr-error', e]),
        onprogress: () => events.push(['progress']),
      });
      req.abort();
      const dl = GM_download('https://example.com/f.bin', 'f.bin');
      dl.abort();
      const menuId = GM_registerMenuCommand('Acao', (ev) => events.push(['menu', ev]), { accessKey: 'a' });
      const menuId2 = GM_registerMenuCommand('Outra', () => {});
      GM_unregisterMenuCommand('Outra');
      const tab = GM_openInTab('https://example.com/tab', { active: true });
      tab.onclose = () => events.push(['tab-close']);
      tab.close();
      GM_setClipboard('abc', 'text');
      GM_notification({ text: 'oi', title: 'T', onclick: () => events.push(['notif-click']) });
      const notifPromise = GM.notification({ text: 'promise' });
      globalThis.__api = { menuId, tab };
      globalThis.__events = events;
      globalThis.__notifPromise = notifPromise;
    `,
  });
  const { sandbox, transport: t } = runBundle(bundle, { transport });
  await WAIT();
  const methods = t.calls.map((c) => c.method);
  assert.deepEqual(methods, [
    'xhr', 'xhrAbort', 'download', 'downloadAbort', 'menu.register',
    'menu.register', 'menu.unregister', 'tab.open', 'tab.close', 'clipboard',
    'notification', 'notification',
  ]);
  assert.equal(sandbox.__api.menuId.startsWith('m'), true);
  assert.equal(sandbox.__api.tab.tabId, 77);
  const xhrCall = t.calls.find((c) => c.method === 'xhr');
  assert.equal(xhrCall.args.details.url, 'https://example.com/x');
  assert.equal(xhrCall.args.details.headers.a, 'b');
  assert.equal(xhrCall.args.details.context, undefined);
  assert.deepEqual(plain(xhrCall.args.eventNames.slice().sort()), ['onerror', 'onload', 'onprogress']);
  const downloadCall = t.calls.find((c) => c.method === 'download');
  assert.equal(downloadCall.args.details.url, 'https://example.com/f.bin');
  assert.equal(downloadCall.args.details.name, 'f.bin');
  const xhrId = xhrCall.args.id;
  t.emit({ type: 'callback', id: xhrId, event: 'load', data: { status: 200 } });
  assert.deepEqual(plain(sandbox.__events[0]), ['xhr-load', { status: 200 }]);
  const menuCall = t.calls.find((c) => c.method === 'menu.register');
  t.emit({ type: 'callback', id: menuCall.args.id, event: 'click', data: { key: 'a' } });
  assert.deepEqual(plain(sandbox.__events[1]), ['menu', { key: 'a' }]);
  const tabCall = t.calls.find((c) => c.method === 'tab.open');
  t.emit({ type: 'callback', id: tabCall.args.id, event: 'closed' });
  assert.equal(sandbox.__api.tab.closed, true);
  assert.deepEqual(plain(sandbox.__events[2]), ['tab-close']);
  const notifCall = t.calls.find((c) => c.method === 'notification' && c.args.details.text === 'oi');
  t.emit({ type: 'callback', id: notifCall.args.id, event: 'click', data: { type: 'click' } });
  assert.deepEqual(plain(sandbox.__events[3]), ['notif-click']);
  const notifPromiseCall = t.calls.find((c) => c.method === 'notification' && c.args.details.text === 'promise');
  t.emit({ type: 'callback', id: notifPromiseCall.args.id, event: 'click', data: {} });
  assert.equal(await sandbox.__notifPromise, true);
});

test('DOM APIs, resources e log', () => {
  const logs = [];
  const bundle = buildScriptBundle({
    meta: {
      name: 'DOM',
      grants: ['GM_addStyle', 'GM_addElement', 'GM_getResourceText', 'GM_getResourceURL', 'GM_log'],
    },
    scriptId: 'sid3',
    token: 'tok3',
    resources: {
      logo: { url: 'https://example.com/l.png', mime: 'image/png', text: 'hello' },
    },
    userCode: `
      const style = GM_addStyle('body { color: red; }');
      const el = GM_addElement('div', { id: 'x', textContent: 'hi' });
      const el2 = GM_addElement(document.body, 'span', { class: 'c' });
      GM_log('msg', 2);
      globalThis.__res = {
        styleTag: style.tagName,
        styleText: style.textContent,
        styleParent: style === document.head.children[0],
        elText: el.textContent,
        elId: el.attrs.id,
        elParent: el === document.body.children[0],
        el2Class: el2.attrs.class,
        resText: GM_getResourceText('logo'),
        resUrl: GM_getResourceURL('logo'),
        resUrlDot: typeof GM.getResourceUrl,
      };
    `,
  });
  const { sandbox, document, logs: captured } = runBundle(bundle, { logs });
  assert.equal(sandbox.__res.styleTag, 'STYLE');
  assert.equal(sandbox.__res.styleText, 'body { color: red; }');
  assert.equal(sandbox.__res.styleParent, true);
  assert.equal(sandbox.__res.elText, 'hi');
  assert.equal(sandbox.__res.elId, 'x');
  assert.equal(sandbox.__res.elParent, true);
  assert.equal(sandbox.__res.el2Class, 'c');
  assert.equal(sandbox.__res.resText, 'hello');
  assert.equal(sandbox.__res.resUrl, 'data:image/png;base64,aGVsbG8=');
  assert.equal(sandbox.__res.resUrlDot, 'function');
  assert.equal(document.body.children.length, 2);
  assert.deepEqual(plain(logs[0]), ['msg', 2]);
  assert.equal(captured.length, 1);
});

test('@require concatenado em ordem e sem quebrar com inicio perigoso', () => {
  const reqs = [
    'globalThis.__order = (globalThis.__order || "") + "A";',
    '/* comentario */\n(function () { globalThis.__order += "B"; })()',
    '\nglobalThis.__order += "C";',
  ];
  const merged = concatRequires(reqs, 'globalThis.__order += "D"; globalThis.__res = { order: globalThis.__order };');
  assert.equal(merged.includes('globalThis.__order = (globalThis.__order || "") + "A";'), true);

  const bundle = buildScriptBundle({
    meta: { name: 'Req', grants: ['GM_getValue'] },
    scriptId: 'sid4',
    token: 'tok4',
    values: { k: 'v' },
    requires: reqs,
    userCode: 'globalThis.__order += "D"; globalThis.__res = { order: globalThis.__order, k: GM_getValue("k") };',
  });
  const { sandbox } = runBundle(bundle);
  assert.deepEqual(plain(sandbox.__res), { order: 'ABCD', k: 'v' });

  const unsafeReq = concatRequires(['var a = 1', '(function(){})()'], 'var b = 2;');
  assert.equal(unsafeReq.includes('var a = 1'), true);
  assert.equal(unsafeReq.includes('(function(){})()'), true);
  assert.equal(/;\s*;?\(function\(\)\{\}\)\(\)/.test(unsafeReq), true);
});

test('escape de JSON/metadata e grant none/sem grant', () => {
  const trickyName = 'X"; globalThis.__pwned = 1; //';
  const meta = {
    name: trickyName,
    namespace: 'ns',
    version: '1',
    grants: ['GM_getValue'],
    resources: {},
  };
  const bundle = buildScriptBundle({
    meta,
    scriptId: 'sid5',
    token: 'tok5',
    metaStr: '// ==UserScript==\n// @name </script>\u2028\n// ==/UserScript==',
    values: { s: 'val</script>\u2028"quote"' },
    userCode: 'globalThis.__res = { name: GM_info.script.name, metaStr: GM_info.scriptMetaStr, val: GM_getValue("s") };',
  });
  const { sandbox } = runBundle(bundle);
  assert.equal(sandbox.__pwned, undefined);
  assert.equal(sandbox.__res.name, trickyName);
  assert.equal(sandbox.__res.metaStr.includes('</script>'), true);
  assert.equal(sandbox.__res.metaStr.includes('\u2028'), true);
  assert.equal(sandbox.__res.val, 'val</script>\u2028"quote"');

  const noneBundle = buildScriptBundle({
    meta: { name: 'None', grants: ['none', 'GM_getValue', 'unsafeWindow'] },
    scriptId: 'sid6',
    token: 'tok6',
    userCode: 'globalThis.__res = { val: typeof GM_getValue, dot: typeof GM.getValue, info: GM_info.script.name, unsafe: typeof unsafeWindow, gmInfo: typeof GM_info };',
  });
  const noneRun = runBundle(noneBundle);
  assert.deepEqual(plain(noneRun.sandbox.__res), {
    val: 'undefined',
    dot: 'undefined',
    info: 'None',
    unsafe: 'undefined',
    gmInfo: 'object',
  });

  const noGrant = buildScriptBundle({
    meta: { name: 'NoGrant', grants: [] },
    scriptId: 'sid7',
    token: 'tok7',
    userCode: 'globalThis.__res = { val: typeof GM_getValue, info: typeof GM_info };',
  });
  assert.deepEqual(plain(runBundle(noGrant).sandbox.__res), { val: 'undefined', info: 'object' });
});

test('grant window.close/focus sobrescreve window e envia ao transporte', async () => {
  const transport = makeTransport();
  const bundle = buildScriptBundle({
    meta: { name: 'Win', grants: ['window.close', 'window.focus'] },
    scriptId: 'sid8',
    token: 'tok8',
    userCode: 'window.close(); window.focus();',
  });
  const { transport: t } = runBundle(bundle, { transport });
  await WAIT();
  assert.deepEqual(plain(t.calls.map((c) => c.method)), ['window.close', 'window.focus']);
});

test('generateShim retorna expressao avaliavel com GM/GM_info/api', () => {
  const expr = generateShim({ meta: { name: 'G', grants: ['GM_getValue'] }, scriptId: 's', token: 't', values: { a: 1 } });
  const sandbox = { __sideagentTransport: makeTransport() };
  vm.createContext(sandbox);
  const result = vm.runInContext(`(${expr})`, sandbox);
  assert.equal(typeof result.GM.getValue, 'function');
  assert.equal(typeof result.api.GM_getValue, 'function');
  assert.equal(result.GM_info.script.name, 'G');
});

test('GM_log envia log ao transporte alem do console', async () => {
  const transport = makeTransport();
  const logs = [];
  const bundle = buildScriptBundle({
    meta: { name: 'Log', grants: ['GM_log'] },
    scriptId: 'sid9',
    token: 'tok9',
    userCode: 'GM_log("hello", { a: 1 }); GM.log("dot");',
  });
  runBundle(bundle, { transport, logs });
  await WAIT();
  const logCalls = transport.calls.filter((c) => c.method === 'log');
  assert.equal(logCalls.length, 2);
  assert.deepEqual(plain(logCalls[0].args.args), ['hello', '{"a":1}']);
  assert.deepEqual(plain(logCalls[1].args.args), ['dot']);
  assert.equal(logs.length >= 2, true);
});

test('GM_audio: GM_audio callback + GM.audio Promise + listener de estado', async () => {
  const transport = makeTransport((req) => {
    if (req.method === 'audio.getState') return Promise.resolve({ isMuted: true, isAudible: false, muteReason: 'extension' });
    return Promise.resolve({ ok: true });
  });
  const bundle = buildScriptBundle({
    meta: { name: 'Audio', grants: ['GM_audio'] },
    scriptId: 'sidA',
    token: 'tokA',
    userCode: `
      globalThis.__audioTypes = [typeof GM_audio, typeof GM.audio];
      GM_audio.getState((state) => { globalThis.__audioCb = state; });
      globalThis.__audioP = GM.audio.getState().then((state) => { globalThis.__audioPs = state; });
      globalThis.__audioEvents = [];
      globalThis.__audioListener = (ev) => { globalThis.__audioEvents.push(ev); };
      GM_audio.addStateChangeListener(globalThis.__audioListener);
      globalThis.__audioApi = {
        remove: (l) => GM_audio.removeStateChangeListener(l),
        setMute: (d) => GM.audio.setMute(d),
      };
    `,
  });
  const { sandbox, transport: t } = runBundle(bundle, { transport });
  await sandbox.__audioP;
  await WAIT();
  assert.deepEqual(plain(sandbox.__audioTypes), ['object', 'object']);
  assert.deepEqual(plain(sandbox.__audioCb), { isMuted: true, isAudible: false, muteReason: 'extension' });
  assert.deepEqual(plain(sandbox.__audioPs), { isMuted: true, isAudible: false, muteReason: 'extension' });
  const calls = t.calls.map((c) => c.method);
  assert.equal(calls.includes('audio.getState'), true);
  assert.equal(calls.includes('audio.addListener'), true);
  const addCall = t.calls.find((c) => c.method === 'audio.addListener');
  t.emit({ type: 'callback', id: addCall.args.id, event: 'audio', data: { muted: 'user', audible: true } });
  assert.deepEqual(plain(sandbox.__audioEvents), [{ muted: 'user', audible: true }]);
  await sandbox.__audioApi.remove(sandbox.__audioListener);
  await sandbox.__audioApi.setMute({ isMuted: false });
  assert.equal(t.calls.some((c) => c.method === 'audio.removeListener'), true);
  const setCall = t.calls.find((c) => c.method === 'audio.setMute');
  assert.deepEqual(plain(setCall.args.details), { isMuted: false });
});

test('window.onurlchange: exposicao null e evento urlchange', () => {
  const transport = makeTransport();
  const bundle = buildScriptBundle({
    meta: { name: 'Url', grants: ['window.onurlchange'] },
    scriptId: 'sidU',
    token: 'tokU',
    userCode: `
      globalThis.__urlSupported = window.onurlchange === null;
      globalThis.__urlEvents = [];
      window.onurlchange = (info) => {
        globalThis.__urlEvents.push({ oldURL: info.oldURL, newURL: info.newURL, detail: info.detail });
      };
    `,
  });
  const { sandbox, transport: t } = runBundle(bundle, { transport });
  assert.equal(sandbox.__urlSupported, true);
  t.emit({ type: 'urlchange', data: { oldURL: 'https://a.test/1', newURL: 'https://a.test/2' } });
  assert.deepEqual(plain(sandbox.__urlEvents), [{
    oldURL: 'https://a.test/1',
    newURL: 'https://a.test/2',
    detail: { oldURL: 'https://a.test/1', newURL: 'https://a.test/2' },
  }]);

  const noGrant = buildScriptBundle({
    meta: { name: 'NoUrl', grants: [] },
    scriptId: 'sidU2',
    token: 'tokU2',
    userCode: 'globalThis.__urlSupported = window.onurlchange === null; globalThis.__urlEvents = []; window.onurlchange = () => { globalThis.__urlEvents.push(1); };',
  });
  const run = runBundle(noGrant);
  assert.equal(run.sandbox.__urlSupported, false);
  run.transport.emit({ type: 'urlchange', data: { oldURL: 'a', newURL: 'b' } });
  assert.deepEqual(plain(run.sandbox.__urlEvents), []);
});
