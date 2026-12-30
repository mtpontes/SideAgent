import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CHAT_TITLE,
  LEGACY_CHAT_TITLE,
  normalizeTitle,
  titleFromMessages,
  previewFromMessages,
  sortChatEntries,
  entryMatchesQuery,
  chatMatchesQuery,
  normalizeIndex,
  normalizeChatRecord,
  nextAutoTitle,
  metaFromChat,
  buildChatExport,
  parseChatImportText,
} from '../src/core/chats.js';
import { LIMITS, PAGE_CONTEXT_PREFIX } from '../src/shared/constants.js';

const userMsg = (content) => ({ role: 'user', content });

test('normalizeTitle colapsa espacos, trunca e usa fallback', () => {
  assert.equal(normalizeTitle('  Meu   chat \n novo '), 'Meu chat novo');
  assert.equal(normalizeTitle(''), DEFAULT_CHAT_TITLE);
  assert.equal(normalizeTitle('x'.repeat(120)).length, LIMITS.MAX_CHAT_TITLE);
});

test('titleFromMessages usa a primeira mensagem do usuario', () => {
  const messages = [
    { role: 'system', content: 'ctx' },
    userMsg('   '),
    userMsg('Criar um userscript para esconder a sidebar e testar em todas as paginas do site'),
    { role: 'assistant', content: 'ok' },
  ];
  const title = titleFromMessages(messages);
  assert.equal(title.length <= 48, true);
  assert.equal(title.startsWith('Criar um userscript'), true);
  assert.equal(title.endsWith('...'), true);
  assert.equal(titleFromMessages([{ role: 'assistant', content: 'oi' }]), DEFAULT_CHAT_TITLE);
});

test('previewFromMessages usa a ultima mensagem visivel', () => {
  const messages = [
    userMsg('pergunta'),
    { role: 'assistant', content: '' },
    { role: 'assistant', content: 'Resposta   final\ncom quebra' },
    { role: 'system', content: 'ctx' },
  ];
  assert.equal(previewFromMessages(messages), 'Resposta final com quebra');
  assert.equal(previewFromMessages([]), '');
});

test('sortChatEntries ordena fixados primeiro e depois updatedAt desc', () => {
  const entries = [
    { id: 'a', pinned: false, updatedAt: 10 },
    { id: 'b', pinned: true, updatedAt: 5 },
    { id: 'c', pinned: false, updatedAt: 30 },
    { id: 'd', pinned: true, updatedAt: 20 },
  ];
  assert.deepEqual(sortChatEntries(entries).map((e) => e.id), ['d', 'b', 'c', 'a']);
});

test('busca ignora acentos e diferencia maiusculas; cobre titulo/preview e conteudo', () => {
  const entry = { title: 'Depuracao de Userscript', preview: 'Erro de CORS no localhost' };
  assert.equal(entryMatchesQuery(entry, 'depuracao'), true);
  assert.equal(entryMatchesQuery(entry, 'DPlotacao'), false);
  assert.equal(entryMatchesQuery(entry, 'cors no localhost'), true);
  assert.equal(chatMatchesQuery([userMsg('Falando sobre configuracao'), { role: 'assistant', content: 'ok' }], 'configuracao'), true);
  assert.equal(chatMatchesQuery([{ role: 'system', content: 'configuracao' }], 'configuracao'), false);
});

test('normalizeIndex tolera entrada invalida e escolhe ativo valido', () => {
  assert.deepEqual(normalizeIndex(null), { version: 1, activeChatId: null, order: [], entries: {} });
  const index = normalizeIndex({
    activeChatId: 'sumiu',
    order: ['a', 'x'],
    entries: {
      a: { title: 'A', updatedAt: 10, archived: false },
      b: { title: 'B', updatedAt: 20, archived: false },
      c: { title: 'C', updatedAt: 30, archived: true },
    },
  });
  assert.deepEqual(index.order, ['a', 'b', 'c']);
  assert.equal(index.activeChatId, 'b');
  assert.equal(index.entries.a.id, 'a');
});

test('normalizeChatRecord valida registro', () => {
  assert.equal(normalizeChatRecord(null), null);
  assert.equal(normalizeChatRecord({ title: 'sem id' }), null);
  const record = normalizeChatRecord({ id: '1', title: 'Chat', messages: [{ role: 'user', content: 'oi' }, null] });
  assert.equal(record.title, 'Chat');
  assert.equal(record.messages.length, 1);
  assert.equal(record.pinned, false);
});

test('nextAutoTitle so troca o titulo padrao na primeira mensagem do usuario', () => {
  assert.equal(nextAutoTitle(DEFAULT_CHAT_TITLE, [userMsg('Fazer algo na pagina')]), 'Fazer algo na pagina');
  assert.equal(nextAutoTitle('Meu titulo', [userMsg('outra coisa')]), 'Meu titulo');
  assert.equal(nextAutoTitle(DEFAULT_CHAT_TITLE, [{ role: 'assistant', content: 'oi' }]), DEFAULT_CHAT_TITLE);
});

test('metaFromChat resume metadados e preview', () => {
  const chat = { id: 'c1', title: 'Chat', createdAt: 1, updatedAt: 2, messages: [userMsg('oi')] };
  const meta = metaFromChat(chat);
  assert.equal(meta.id, 'c1');
  assert.equal(meta.messageCount, 1);
  assert.equal(meta.preview, 'oi');
  assert.equal(meta.pinned, false);
});

test('buildChatExport remove system/contexto de pagina e sanitiza tool calls parciais', () => {
  const payload = buildChatExport({
    title: LEGACY_CHAT_TITLE,
    messages: [
      { role: 'system', content: `${PAGE_CONTEXT_PREFIX} - dados]\n{}` },
      userMsg('faz'),
      { role: 'assistant', content: '', tool_calls: [{ id: 'x', type: 'function', function: { name: 'click', arguments: '{}' } }] },
      { role: 'assistant', content: 'feito' },
    ],
  });
  assert.equal(payload.version, 1);
  assert.equal(payload.chat.title, LEGACY_CHAT_TITLE);
  assert.deepEqual(payload.chat.messages, [userMsg('faz'), { role: 'assistant', content: 'feito' }]);
});

test('parseChatImportText valida, sanitiza e ignora mensagens invalidas/system', () => {
  const imported = parseChatImportText(JSON.stringify({
    version: 1,
    chat: {
      title: '  Importado  ',
      messages: [
        { role: 'system', content: 'ignore' },
        userMsg('oi'),
        { role: 'assistant', content: 123 },
        { role: 'tool', tool_call_id: 'orfa', content: 'x' },
        null,
      ],
    },
  }));
  assert.equal(imported.title, 'Importado');
  assert.deepEqual(imported.messages, [userMsg('oi'), { role: 'assistant', content: '123' }]);

  assert.throws(() => parseChatImportText(''), /vazio/i);
  assert.throws(() => parseChatImportText('{nope'), /JSON invalido/);
  assert.throws(() => parseChatImportText('{"chat":{}}'), /messages ausente/);
  assert.throws(() => parseChatImportText(`{"chat":{"messages":[]}}${' '.repeat(LIMITS.MAX_CHAT_IMPORT_BYTES + 1)}`), /muito grande/i);
});

