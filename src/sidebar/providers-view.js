// Tela Provedores: catalogo local-first, configuracao, credenciais e teste de conexao.
import { PROVIDERS, getProvider, listProviders, getProviderConfig, saveProviderConfig, removeProviderKey, resetProviderConfig } from '../providers/index.js';
import { validateProviderBaseUrl, normalizeProviderHeaders, maskSecret } from '../core/provider-config.js';
import { els } from './ui.js';
import { icon } from './icons.js';

const state = {
  mode: 'list',
  editingId: null,
  banner: '',
  bannerError: false,
  statuses: {},
  checkedLocals: false,
  form: null,
};

let root;
let toolbar;
let bannerEl;
let contentEl;
let onChangeCb = null;

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'value') node.value = value;
    else if (key === 'checked') node.checked = Boolean(value);
    else if (key === 'disabled') node.disabled = Boolean(value);
    else if (key === 'placeholder') node.placeholder = value;
    else if (key === 'title') node.title = value;
    else if (key === 'type') node.type = value;
    else node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child == null) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

function setBanner(text, isError = false) {
  state.banner = text || '';
  state.bannerError = isError;
}

function headersToText(headers) {
  return Object.entries(headers || {}).map(([k, v]) => `${k}: ${v}`).join('\n');
}

function parseHeadersText(text) {
  const out = {};
  for (const line of String(text || '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const idx = trimmed.indexOf(':');
    if (idx <= 0) continue;
    out[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
  }
  return normalizeProviderHeaders(out);
}

function requiresKeyFor(provider) {
  const meta = provider;
  const preset = provider.activePreset;
  return Boolean(meta.requiresKey || preset?.requiresKey);
}

function keyStatusText(provider, config) {
  if (config.hasLocalKey) return 'chave salva localmente';
  if (config.hasSessionKey) return 'chave apenas na sessao';
  if (config.apiKey) return 'chave padrao';
  return requiresKeyFor(provider) ? 'sem chave' : 'sem chave (opcional)';
}

function statusLabel(id) {
  const st = state.statuses[id];
  if (!st) return 'nao testado';
  if (st.status === 'loading') return 'testando...';
  if (st.status === 'online') return `online (${st.models} modelos)`;
  return `offline: ${st.error || 'falha'}`;
}

async function checkStatus(id, { quiet = false } = {}) {
  const provider = getProvider(id);
  state.statuses[id] = { status: 'loading', error: null, models: 0 };
  if (!quiet && state.mode === 'list') render();
  const res = await provider.listModels();
  state.statuses[id] = res.ok
    ? { status: 'online', error: null, models: res.models.length }
    : { status: 'offline', error: res.error || 'falha', models: 0 };
  if (state.mode === 'list') render();
  return res;
}

async function checkLocalProviders() {
  const locals = listProviders().filter((p) => p.local);
  locals.forEach((p) => { state.statuses[p.id] = { status: 'loading', error: null, models: 0 }; });
  if (state.mode === 'list') render();
  await Promise.all(locals.map((p) => checkStatus(p.id, { quiet: true })));
  state.checkedLocals = true;
  if (state.mode === 'list') render();
}

async function notifyChange() {
  try { if (onChangeCb) await onChangeCb(); } catch { /* ignore */ }
}

function renderList() {
  contentEl.innerHTML = '';
  for (const def of listProviders()) {
    const config = getProviderConfig(def.id);
    const st = state.statuses[def.id];
    const statusClass = st?.status === 'online' ? 'online' : st?.status === 'offline' ? 'offline' : st?.status === 'loading' ? 'loading' : '';
    const metaParts = [config.baseUrl || '(sem baseURL)'];
    if (config.defaultModel) metaParts.push(`modelo padrao: ${config.defaultModel}`);
    if (def.activePreset?.label) metaParts.push(`preset: ${def.activePreset.label}`);
    const actions = el('div', { class: 'script-actions' },
      el('button', { class: 'btn-secondary btn-small', onclick: () => openEditor(def.id) }, icon('edit'), 'Configurar'),
      el('button', { class: 'btn-secondary btn-small', onclick: async () => {
        const res = await checkStatus(def.id);
        if (!res.ok) setBanner(`${def.label}: ${res.error || 'falha'}`, true);
        else setBanner(`${def.label}: conexao OK (${res.models.length} modelos).`);
        render();
      } }, icon('refresh'), 'Testar conexao'),
      (config.hasLocalKey || config.hasSessionKey) ? el('button', { class: 'btn-secondary btn-small', onclick: async () => {
        await removeProviderKey(def.id);
        setBanner(`Chave de ${def.label} removida.`);
        await notifyChange();
        render();
      } }, 'Remover chave') : null,
    );
    const card = el('div', { class: 'script-card' },
      el('div', { class: 'script-card-top' },
        el('div', { class: 'script-heading' },
          el('div', { class: 'script-title-row' },
            el('div', { class: 'script-name', text: def.label }),
            el('span', { class: `badge ${def.local ? 'provider-badge-local' : 'badge-muted'}`, text: def.local ? 'local' : 'nuvem' }),
            el('span', { class: `provider-status ${statusClass}`, text: statusLabel(def.id), title: st?.error || '' }),
          ),
          el('div', { class: 'script-meta', text: metaParts.join(' | ') }),
          el('div', { class: 'muted', text: `Credencial: ${keyStatusText(def, config)}` }),
        ),
      ),
      actions,
    );
    contentEl.appendChild(card);
  }
}

function openEditor(id) {
  const def = PROVIDERS[id];
  if (!def) return;
  const config = getProviderConfig(id);
  state.mode = 'editor';
  state.editingId = id;
  state.form = {
    baseUrl: config.baseUrl || '',
    headersText: headersToText(config.headers),
    defaultModel: config.defaultModel || '',
    timeoutMs: config.timeoutMs || 30000,
    rateLimitMax: config.rateLimit?.maxRequests ?? (def.local ? 0 : 20),
    preset: config.preset || '',
    apiKey: '',
    rememberKey: config.hasLocalKey || !config.hasSessionKey,
    hasKey: Boolean(config.hasLocalKey || config.hasSessionKey || config.apiKey),
  };
  state.banner = '';
  render();
}

function renderEditor() {
  contentEl.innerHTML = '';
  const def = PROVIDERS[state.editingId];
  const f = state.form;
  const baseCheck = validateProviderBaseUrl(f.baseUrl);
  const field = (label, input, extra) => el('div', {}, el('div', { class: 'field-label', text: label }), input, extra || null);
  const presetRow = def.presets?.length
    ? field('Preset', (() => {
      const sel = el('select', { class: 'select', onchange: (e) => {
        const preset = def.presets.find((p) => p.id === e.target.value);
        f.preset = e.target.value;
        if (preset?.baseUrl) f.baseUrl = preset.baseUrl;
        if (preset?.defaultModel && !f.defaultModel) f.defaultModel = preset.defaultModel;
        render();
      } }, ...def.presets.map((p) => el('option', { value: p.id, text: p.label })));
      sel.value = f.preset || 'custom';
      return sel;
    })())
    : null;
  const baseInput = el('input', {
    class: 'text-input',
    value: f.baseUrl,
    placeholder: def.defaults?.baseUrl || 'https://...',
    oninput: (e) => { f.baseUrl = e.target.value; },
  });
  const resetDefault = el('button', { class: 'btn-secondary btn-small', onclick: () => {
    f.baseUrl = def.defaults?.baseUrl || '';
    render();
  } }, 'Restaurar padrao');
  const baseError = !baseCheck.ok ? el('div', { class: 'provider-warning', text: baseCheck.error }) : null;
  const baseNote = baseCheck.ok && baseCheck.local
    ? el('div', { class: 'muted', text: 'Host local/LAN: HTTP permitido com aviso. Nada sai da sua rede.' })
    : baseCheck.ok ? el('div', { class: 'provider-warning', text: 'Provedor externo: o contexto da pagina sera enviado a este servidor.' }) : null;
  const apiInput = el('input', {
    class: 'text-input',
    type: 'password',
    value: f.apiKey,
    placeholder: f.hasKey ? 'chave configurada (digite para substituir)' : 'opcional para locais',
    autocomplete: 'off',
    oninput: (e) => { f.apiKey = e.target.value; },
  });
  const keyButtons = el('div', { class: 'provider-key-row' },
    el('label', { class: 'chat-filter' },
      el('input', { type: 'checkbox', checked: f.rememberKey, onchange: (e) => { f.rememberKey = e.target.checked; } }),
      el('span', { text: 'Salvar chave neste navegador' }),
    ),
    f.hasKey ? el('button', { class: 'btn-secondary btn-small', onclick: async () => {
      await removeProviderKey(def.id);
      setBanner(`Chave de ${def.label} removida.`);
      await notifyChange();
      openEditor(def.id);
    } }, 'Remover chave') : null,
  );
  const headersArea = el('textarea', {
    class: 'text-input',
    value: f.headersText,
    placeholder: 'X-Custom: valor',
    oninput: (e) => { f.headersText = e.target.value; },
  });
  const modelInput = el('input', {
    class: 'text-input',
    value: f.defaultModel,
    placeholder: 'ex.: gpt-4o-mini / llama3.1 / modelo local',
    oninput: (e) => { f.defaultModel = e.target.value; },
  });
  const timeoutInput = el('input', {
    class: 'text-input',
    type: 'number',
    value: String(f.timeoutMs),
    oninput: (e) => { f.timeoutMs = Number(e.target.value); },
  });
  const rateLimitInput = el('input', {
    class: 'text-input',
    type: 'number',
    min: '0',
    value: String(f.rateLimitMax),
    oninput: (e) => { f.rateLimitMax = Number(e.target.value); },
  });
  const save = async () => {
    const check = validateProviderBaseUrl(f.baseUrl);
    if (!check.ok) { setBanner(check.error, true); render(); return; }
    const apiKey = f.apiKey.trim();
    try {
      await saveProviderConfig(def.id, {
        baseUrl: check.url,
        headers: parseHeadersText(f.headersText),
        defaultModel: f.defaultModel.trim(),
        timeoutMs: f.timeoutMs,
        rateLimit: { maxRequests: f.rateLimitMax },
        preset: def.presets?.length ? (f.preset || 'custom') : undefined,
        apiKey: apiKey || undefined,
        rememberKey: f.rememberKey,
      }, { rememberKey: f.rememberKey });
      setBanner(`${def.label}: configuracao salva.`);
      await notifyChange();
      await checkStatus(def.id, { quiet: true });
      if (state.statuses[def.id]?.status === 'offline') setBanner(`${def.label} salvo, mas conexao falhou: ${state.statuses[def.id].error}`, true);
      state.mode = 'list';
    } catch (e) {
      setBanner(String(e?.message || e), true);
    }
    render();
  };
  const testSaved = async () => {
    const res = await checkStatus(def.id, { quiet: true });
    if (!res.ok) setBanner(`Teste (config salva): ${res.error || 'falha'}`, true);
    else setBanner(`Teste (config salva): OK (${res.models.length} modelos).`);
    render();
  };
  contentEl.append(
    el('div', { class: 'scripts-toolbar' },
      el('button', { class: 'btn-ghost btn-small', onclick: () => { state.mode = 'list'; render(); } }, icon('arrowLeft'), 'Voltar'),
      el('span', { class: 'flex-spacer' }),
      el('button', { class: 'btn-secondary btn-small', onclick: testSaved }, icon('refresh'), 'Testar salvo'),
      el('button', { class: 'btn-primary btn-small', onclick: save }, icon('save'), 'Salvar'),
    ),
    el('div', { class: 'script-card' },
      el('div', { class: 'script-title-row' },
        el('div', { class: 'script-name', text: def.label }),
        el('span', { class: `badge ${def.local ? 'provider-badge-local' : 'badge-muted'}`, text: def.local ? 'local' : 'nuvem' }),
      ),
      el('div', { class: 'muted', text: def.local ? 'Servidor local/LAN (Ollama, Basalt ou OpenAI-compatible).' : 'Servidor externo (HTTPS obrigatorio para hosts remotos).' }),
      el('div', { class: 'provider-form-grid' },
        presetRow,
        field('Base URL', el('div', { class: 'provider-key-row' }, baseInput, resetDefault), baseError || baseNote),
        field('API key', apiInput, keyButtons),
        field('Headers extras (Nome: valor por linha)', headersArea),
        field('Modelo padrao (fallback se a lista falhar)', modelInput),
        field('Timeout (ms)', timeoutInput),
        field('Limite de requisicoes/min (0 = desligado)', rateLimitInput),
      ),
      el('div', { class: 'muted', text: 'A chave fica fora do historico, do prompt e dos logs. Se "Salvar chave neste navegador" estiver desmarcado, ela fica apenas na sessao (storage.session).' }),
    ),
  );
}

function render() {
  if (!root) return;
  bannerEl.innerHTML = '';
  if (state.banner) bannerEl.appendChild(el('div', { class: `banner${state.bannerError ? ' error' : ''}`, role: state.bannerError ? 'alert' : 'status', text: state.banner }));
  if (state.mode === 'editor') renderEditor();
  else renderList();
}

function initProvidersView({ onChange } = {}) {
  onChangeCb = onChange || null;
  root = els.providersRoot;
  if (!root) return;
  root.innerHTML = '';
  toolbar = el('div', { class: 'scripts-toolbar' },
    el('button', { class: 'btn-secondary', onclick: () => { checkLocalProviders(); } }, icon('refresh'), 'Testar locais'),
    el('button', { class: 'btn-secondary', onclick: () => { state.mode = 'list'; state.banner = ''; render(); } }, 'Lista'),
  );
  bannerEl = el('div', {});
  contentEl = el('div', { class: 'scripts-content' });
  root.append(toolbar, bannerEl, contentEl);
  render();
}

async function refreshProvidersView() {
  state.mode = state.mode === 'editor' ? 'editor' : 'list';
  if (state.mode === 'list') {
    render();
    if (!state.checkedLocals) checkLocalProviders();
  } else {
    // preserva o formulario aberto; atualiza apenas o banner
    render();
  }
}

export { initProvidersView, refreshProvidersView };
