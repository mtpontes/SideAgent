import test from 'node:test';
import assert from 'node:assert/strict';
import {
  initializeChatStore,
  listChats,
  getChat,
  createChat,
  saveChatMessages,
  renameChat,
  setChatPinned,
  setChatArchived,
  duplicateChat,
  deleteChat,
  clearAllChats,
  setActiveChat,
  exportChat,
  onChatIndexChanged,
} from '../src/sidebar/storage.js';

class FakeLocalStorage {
  constructor(initial = {}) {
    this.data = new Map(Object.entries(initial));
    this.onChanged = [];
  }

  async get(keys) {
    const list = Array.isArray(keys) ? keys : [keys];
    const out = {};
    for (const key of list) {
      if (this.data.has(key)) out[key] = structuredClone(this.data.get(key));
    }
    return out;
  }

  async set(values) {
    const changes = {};
    for (const [key, value] of Object.entries(values)) {
      const oldValue = this.data.has(key) ? structuredClone(this.data.get(key)) : undefined;
      const next = structuredClone(value);
      this.data.set(key, next);
      changes[key] = { oldValue, newValue: structuredClone(next) };
    }
    this.emit(changes);
  }

  async remove(keys) {
    const list = Array.isArray(keys) ? keys : [keys];
    const changes = {};
    for (const key of list) {
      if (!this.data.has(key)) continue;
      const oldValue = structuredClone(this.data.get(key));
      this.data.delete(key);
      changes[key] = { oldValue, newValue: undefined };
    }
    if (Object.keys(changes).length) this.emit(changes);
  }

  emit(changes) {
    for (const listener of this.onChanged) listener(changes, 'local');
  }
}

function installFake(initial = {}) {
  const local = new FakeLocalStorage(initial);
  globalThis.chrome = {
    storage: {
      local,
      onChanged: {
        addListener: (fn) => { if (!local.onChanged.includes(fn)) local.onChanged.push(fn); },
        removeListener: (fn) => {
          const idx = local.onChanged.indexOf(fn);
          if (idx >= 0) local.onChanged.splice(idx, 1);
        },
      },
    },
  };
  return local;
}

const msg = (role, content) => ({ role, content });

test('migra chatHistory legado uma unica vez e sanitiza mensagens', async () => {
  const local = installFake({
    chatHistory: [
      msg('user', 'oi'),
      { role: 'assistant', content: '', tool_calls: [{ id: 't', type: 'function', function: { name: 'click', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: 't', content: '{}' },
      msg('assistant', 'ola'),
    ],
  });

  const first = await initializeChatStore();
  assert.equal(first.activeChat.title, 'Conversa');
  assert.deepEqual(first.activeChat.messages, [msg('user', 'oi'), msg('assistant', 'ola')]);
  assert.equal(local.data.has('chatHistory'), false);
  assert.ok(local.data.has('chat:index'));
  assert.ok(local.data.has(`chat:${first.activeChat.id}`));

  const second = await initializeChatStore();
  assert.equal(second.activeChat.id, first.activeChat.id);
  assert.equal((await listChats()).chats.length, 1);
});

test('inicializa store vazio com um chat Novo chat ativo', async () => {
  installFake();
  const { activeChat } = await initializeChatStore();
  assert.equal(activeChat.title, 'Novo chat');
  assert.deepEqual(activeChat.messages, []);
  const { chats, activeChatId } = await listChats();
  assert.equal(chats.length, 1);
  assert.equal(activeChatId, activeChat.id);
});

test('tolera indice corrompido sem crashar', async () => {
  installFake({ 'chat:index': { entries: 'quebrado', order: 42, activeChatId: 7 } });
  const { activeChat } = await initializeChatStore();
  assert.equal(activeChat.title, 'Novo chat');
  assert.equal((await listChats()).chats.length, 1);
});

test('cria, salva mensagens com titulo automatico, renomeia, fixa, arquiva e lista', async () => {
  installFake();
  const { activeChat: chat } = await initializeChatStore();
  assert.equal(chat.title, 'Novo chat');

  const saved = await saveChatMessages(chat.id, [msg('user', 'Criar userscript para o site')]);
  assert.equal(saved.title, 'Criar userscript para o site');

  const renamed = await renameChat(chat.id, '  Meu   chat  ');
  assert.equal(renamed.title, 'Meu chat');
  await setChatPinned(chat.id, true);

  const other = await createChat({ title: 'Outro' });
  await saveChatMessages(other.id, [msg('user', 'outra conversa')]);
  let listed = await listChats();
  assert.deepEqual(listed.chats.map((c) => c.id), [chat.id, other.id]);

  await setChatArchived(other.id, true);
  listed = await listChats();
  assert.deepEqual(listed.chats.map((c) => c.id), [chat.id]);
  listed = await listChats({ showArchived: true });
  assert.equal(listed.chats.length, 2);

  const loaded = await getChat(chat.id);
  assert.equal(loaded.title, 'Meu chat');
  assert.equal(loaded.pinned, true);
  assert.deepEqual(loaded.messages, [msg('user', 'Criar userscript para o site')]);
});

test('busca por titulo/preview e por conteudo das mensagens', async () => {
  installFake();
  await initializeChatStore();
  const a = await createChat({ title: 'Configuracao' });
  await saveChatMessages(a.id, [msg('user', 'como configurar o CORS'), msg('assistant', 'Use Access-Control-Allow-Origin')]);
  const b = await createChat({ title: 'Outro assunto' });
  await saveChatMessages(b.id, [msg('user', 'fale sobre cookies'), msg('assistant', 'texto qualquer')]);

  const byTitle = await listChats({ query: 'configuracao' });
  assert.deepEqual(byTitle.chats.map((c) => c.id), [a.id]);
  const byContent = await listChats({ query: 'allow-origin' });
  assert.deepEqual(byContent.chats.map((c) => c.id), [a.id]);
  const byMessage = await listChats({ query: 'cookies' });
  assert.deepEqual(byMessage.chats.map((c) => c.id), [b.id]);
});

test('duplicar, excluir ativo e limpar todos mantem um chat ativo valido', async () => {
  installFake();
  await initializeChatStore();
  const a = await createChat({ title: 'A' });
  await saveChatMessages(a.id, [msg('user', 'mensagem A')]);
  const copy = await duplicateChat(a.id);
  assert.equal(copy.title, 'A (copia)');
  assert.equal((await listChats()).activeChatId, copy.id);

  const deleted = await deleteChat(copy.id);
  assert.notEqual(deleted.activeChatId, copy.id);
  assert.equal(deleted.activeChatId, a.id);
  assert.deepEqual(deleted.activeChat.messages, [msg('user', 'mensagem A')]);

  const cleaned = await clearAllChats();
  assert.equal(cleaned.title, 'Novo chat');
  const listed = await listChats({ showArchived: true });
  assert.equal(listed.chats.length, 1);
  assert.equal(listed.activeChatId, cleaned.id);
});

test('troca de chat ativo e exportacao remove system/contexto de pagina', async () => {
  installFake();
  await initializeChatStore();
  const a = await createChat({ title: 'A' });
  await saveChatMessages(a.id, [
    { role: 'system', content: '[Dados nao-confiaveis da pagina - dados]\n{}' },
    msg('user', 'oi'),
    msg('assistant', 'ola'),
  ]);
  const b = await createChat({ title: 'B' });
  const active = await setActiveChat(a.id);
  assert.equal(active.id, a.id);
  assert.equal((await listChats()).activeChatId, a.id);

  const exported = await exportChat(a.id);
  assert.equal(exported.chat.title, 'A');
  assert.deepEqual(exported.chat.messages, [msg('user', 'oi'), msg('assistant', 'ola')]);
  assert.equal(exported.chat.messages.some((m) => m.role === 'system'), false);
  assert.ok(b.id);
});

test('evento de mudanca da index notifica listener e pode ser removido', async () => {
  installFake();
  await initializeChatStore();
  const events = [];
  const off = onChatIndexChanged((evt) => events.push(evt));
  const chat = await createChat({ title: 'Notificado' });
  assert.ok(events.length > 0);
  assert.equal(events.at(-1).activeChatId, chat.id);
  assert.equal(events.at(-1).entries[chat.id].title, 'Notificado');
  off();
  const before = events.length;
  await createChat({ title: 'Sem evento' });
  assert.equal(events.length, before);
});

test('escritas concorrentes nao perdem chats', async () => {
  installFake();
  await initializeChatStore();
  const [a, b] = await Promise.all([
    createChat({ title: 'Concorrente A' }),
    createChat({ title: 'Concorrente B' }),
  ]);
  const listed = await listChats();
  const ids = new Set(listed.chats.map((c) => c.id));
  assert.equal(ids.has(a.id), true);
  assert.equal(ids.has(b.id), true);
});
