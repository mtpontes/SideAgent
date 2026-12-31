// Tela MCP: bridge local, servidores, policies de tools, resources/prompts e auditoria.
import { MSG } from '../shared/constants.js';
import { els, confirmDialog, makeCardActivatable } from './ui.js';
import { icon } from './icons.js';
import { getCapability } from './tool-capability.js';
import { getProvider } from '../providers/index.js';

const state = {
  servers: [],
  bridge: { url: 'http://127.0.0.1:8765', token: '' },
  audit: [],
  banner: '',
  bannerError: false,
  capabilityNote: '',
  mode: 'list',
  editingId: null,
  form: null,
};

let root;
let toolbar;
let bannerEl;
let contentEl;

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

async function mcpCmd(action, payload = {}) {
  const res = await chrome.runtime.sendMessage({ type: MSG.MCP_CMD, action, ...payload });
  if (!res) throw new Error('Sem resposta do background MCP');
  if (res.ok === false) throw new Error(res.error || 'Falha no comando MCP');
  return res;
}

function parseKeyValue(text, sep) {
  const out = {};
  for (const line of String(text || '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const idx = trimmed.indexOf(sep);
    if (idx <= 0) continue;
    out[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + sep.length).trim();
  }
  return out;
}

async function loadCapabilityGate() {
  try {
    const providerId = els.providerSelect?.value || '';
    const model = els.modelSelect?.value || '';
    if (!providerId || !model) { state.capabilityNote = ''; return; }
    let endpoint = '';
    try { endpoint = getProvider(providerId).baseUrl || ''; } catch { /* ignore */ }
    const rec = await getCapability(providerId, model, endpoint);
    if (rec && rec.supported === false) {
      const when = rec.testedAt ? new Date(rec.testedAt).toLocaleString() : '';
      state.capabilityNote = `MCP desativado para ${providerId} / ${model}: tool calling nao suportado${when ? ` (testado em ${when})` : ''}. Troque de modelo ou teste novamente em Config.`;
    } else {
      state.capabilityNote = '';
    }
  } catch { state.capabilityNote = ''; }
}

async function load() {
  try {
    const res = await mcpCmd('list');
    state.servers = res.servers || [];
    state.bridge = res.bridge || { url: 'http://127.0.0.1:8765', token: '' };
    state.audit = res.audit || [];
  } catch (e) {
    setBanner(String(e?.message || e), true);
  }
}

async function refresh() {
  await loadCapabilityGate();
  await load();
  render();
}

function bridgeCard() {
  const urlField = el('input', {
    class: 'text-input',
    value: state.bridge.url || '',
    placeholder: 'http://127.0.0.1:8765',
    'aria-label': 'URL do bridge local',
  });
  const tokenField = el('input', {
    class: 'text-input',
    value: state.bridge.token || '',
    placeholder: 'token',
    'aria-label': 'Token do bridge local',
  });
  const save = async () => {
    try {
      const res = await mcpCmd('saveBridge', { url: urlField.value.trim(), token: tokenField.value.trim() });
      state.bridge = res.bridge;
      setBanner('Bridge local salvo.');
      await load();
    } catch (e) { setBanner(String(e?.message || e), true); }
    render();
  };
  const test = async () => {
    try {
      const res = await chrome.runtime.sendMessage({ type: MSG.MCP_CMD, action: 'testBridge' });
      if (!res?.ok) throw new Error(res?.error || 'Bridge offline');
      setBanner('Bridge local respondeu OK.');
    } catch (e) { setBanner(String(e?.message || e), true); }
    render();
  };
  const port = (() => { try { return new URL(state.bridge.url).port || '8765'; } catch { return '8765'; } })();
  const command = `node mcp/bridge.mjs --port ${port} --token ${state.bridge.token}`;
  return el('div', { class: 'script-card mcp-bridge-card' },
    el('div', { class: 'section-title', text: 'Bridge local (stdio)' }),
    el('div', { class: 'muted', text: 'Necessario apenas para servidores MCP via stdio. Rode manualmente no terminal (Node 22+, sem dependencias).' }),
    el('div', { class: 'scripts-toolbar' }, urlField, tokenField),
    el('pre', { class: 'preview-box', text: command }),
    el('div', { class: 'script-actions' },
      el('button', { class: 'btn-secondary btn-small', onclick: () => { navigator.clipboard?.writeText(command).then(() => { setBanner('Comando copiado.'); render(); }).catch(() => {}); } }, 'Copiar comando'),
      el('button', { class: 'btn-secondary btn-small', onclick: save }, icon('save'), 'Salvar bridge'),
      el('button', { class: 'btn-secondary btn-small', onclick: test }, icon('refresh'), 'Testar bridge'),
    ),
  );
}

function renderList() {
  contentEl.innerHTML = '';
  contentEl.appendChild(bridgeCard());
  if (!state.servers.length) {
    contentEl.appendChild(el('div', { class: 'empty-state' },
      icon('plus'),
      el('div', { class: 'section-title', text: 'Nenhum servidor MCP configurado' }),
      el('div', { class: 'muted', text: 'Adicione um servidor HTTP/SSE ou um comando stdio via bridge local.' }),
    ));
  }
  for (const s of state.servers) {
    const statusClass = s.status === 'connected' ? 'connected' : s.status === 'error' ? 'error' : 'offline';
    const enabledSwitch = el('input', {
      type: 'checkbox',
      class: 'switch-input',
      checked: s.enabled !== false,
      title: s.enabled !== false ? 'Desativar' : 'Ativar',
      'aria-label': `${s.enabled !== false ? 'Desativar' : 'Ativar'} ${s.name}`,
      onchange: async (e) => {
        const want = e.target.checked;
        try {
          const res = await mcpCmd('setEnabled', { id: s.id, enabled: want });
          if (res.error) setBanner(res.error, true);
          else setBanner(want ? `Servidor "${s.name}" ativado.` : `Servidor "${s.name}" desativado.`);
          await load();
        } catch (err) {
          e.target.checked = !want;
          setBanner(String(err?.message || err), true);
        }
        render();
      },
    });
    const toolsBox = el('div', { class: 'mcp-tool-list' });
    for (const t of s.tools || []) {
      const select = el('select', {
        class: 'select',
        'aria-label': `Politica de ${t.name}`,
        onchange: async (e) => {
          try {
            await mcpCmd('setPolicy', { id: s.id, toolName: t.name, policy: e.target.value });
            setBanner(`Politica de "${t.name}" atualizada.`);
            await load();
          } catch (err) { setBanner(String(err?.message || err), true); }
          render();
        },
      }, ...['ask', 'allow', 'deny'].map((v) => el('option', { value: v, text: v })));
      select.value = s.policies?.[t.name] || 'ask';
      toolsBox.appendChild(el('div', { class: 'mcp-tool-row' },
        el('div', {},
          el('div', { class: 'mcp-tool-name', text: t.name }),
          el('div', { class: 'muted', text: `${t.description || ''}${t.annotations?.destructiveHint ? ' [destructive]' : ''}`.slice(0, 180) }),
          el('div', { class: 'muted', text: `agent: ${t.agentName}` }),
        ),
        select,
      ));
    }
    const resources = s.resources || [];
    const prompts = s.prompts || [];
    const details = el('details', {},
      el('summary', { class: 'muted', text: `Tools (${(s.tools || []).length}), resources (${resources.length}), prompts (${prompts.length})` }),
      toolsBox,
      resources.length ? el('div', { class: 'muted', text: `Resources: ${resources.map((r) => r.uri).slice(0, 8).join(', ')}` }) : null,
      prompts.length ? el('div', { class: 'muted', text: `Prompts: ${prompts.map((p) => p.name).slice(0, 8).join(', ')}` }) : null,
    );
    const actions = el('div', { class: 'script-actions' },
      el('button', { class: 'btn-secondary btn-small', onclick: async () => {
        setBanner('Conectando...');
        render();
        try {
          const res = await chrome.runtime.sendMessage({ type: MSG.MCP_CMD, action: 'connect', id: s.id });
          if (!res?.ok) setBanner(res?.error || 'Falha ao conectar', true);
          else setBanner(`Servidor "${s.name}" conectado.`);
          await load();
        } catch (err) { setBanner(String(err?.message || err), true); }
        render();
      } }, icon('refresh'), 'Conectar'),
      el('button', { class: 'btn-secondary btn-small', onclick: async () => {
        try {
          await mcpCmd('disconnect', { id: s.id });
          setBanner(`Servidor "${s.name}" desconectado.`);
          await load();
        } catch (err) { setBanner(String(err?.message || err), true); }
        render();
      } }, 'Desconectar'),
      el('button', { class: 'btn-secondary btn-small', onclick: async () => {
        const ok = await confirmDialog({ title: 'Excluir servidor MCP', message: `Excluir "${s.name}" e suas configuracoes?`, confirmText: 'Excluir' });
        if (!ok) return;
        try {
          await mcpCmd('delete', { id: s.id });
          setBanner('Servidor MCP excluido.');
          await load();
        } catch (err) { setBanner(String(err?.message || err), true); }
        render();
      } }, icon('trash'), 'Excluir'),
    );
    const meta = [s.transport === 'stdio' ? `stdio: ${s.command || ''}` : s.url, s.transport];
    const card = el('div', { class: 'script-card' },
      el('div', { class: 'script-card-top' },
        el('div', { class: 'script-heading' },
          el('div', { class: 'script-title-row' },
            el('div', { class: 'script-name', text: s.name }),
            el('span', { class: `mcp-status ${statusClass}`, text: s.status || 'offline' }),
          ),
          el('div', { class: 'script-meta', text: meta.filter(Boolean).join(' | ') }),
          s.lastError ? el('div', { class: 'banner error', text: s.lastError }) : null,
        ),
        enabledSwitch,
      ),
      details,
      actions,
    );
    makeCardActivatable(card, () => { openEditor(s.id); }, { label: `Editar servidor ${s.name}` });
    contentEl.appendChild(card);
  }
  if (state.audit.length) {
    const lines = state.audit.slice().reverse().map((a) => `${new Date(a.ts).toLocaleTimeString()} ${a.serverName || a.serverId || ''} ${a.tool || ''} ${a.decision || ''} ${a.ok ? 'ok' : 'erro'}${a.error ? ` - ${a.error}` : ''}`);
    contentEl.appendChild(el('details', { class: 'script-card' },
      el('summary', { class: 'section-title', text: 'Auditoria recente' }),
      el('pre', { class: 'preview-box mcp-audit', text: lines.join('\n') }),
    ));
  }
}

function openEditor(id = null) {
  setBanner('');
  const existing = id ? state.servers.find((s) => s.id === id) : null;
  state.mode = 'editor';
  state.editingId = existing?.id || null;
  state.form = {
    name: existing?.name || '',
    transport: existing?.transport || 'http',
    enabled: existing ? existing.enabled !== false : true,
    timeoutMs: existing?.timeoutMs || 30000,
    url: existing?.url || '',
    headersText: '',
    command: existing?.command || '',
    argsText: existing?.args?.join('\n') || '',
    envText: '',
    cwd: existing?.cwd || '',
    headerNames: existing?.headerNames || [],
    envNames: existing?.envNames || [],
  };
  render();
}

function renderEditor() {
  contentEl.innerHTML = '';
  const f = state.form;
  const field = (label, input) => el('label', { class: 'field-label' }, label, input);
  const nameInput = el('input', { class: 'text-input', value: f.name, placeholder: 'filesystem', oninput: (e) => { f.name = e.target.value; } });
  const transportSelect = el('select', { class: 'select', onchange: (e) => { f.transport = e.target.value; render(); } },
    el('option', { value: 'http', text: 'HTTP/SSE' }),
    el('option', { value: 'stdio', text: 'stdio (bridge local)' }),
  );
  transportSelect.value = f.transport;
  const timeoutInput = el('input', { class: 'text-input', type: 'number', value: String(f.timeoutMs), oninput: (e) => { f.timeoutMs = Number(e.target.value); } });
  const rows = [
    field('Nome', nameInput),
    field('Transporte', transportSelect),
    field('Timeout (ms)', timeoutInput),
  ];
  if (f.transport === 'http') {
    rows.push(field('URL', el('input', { class: 'text-input', value: f.url, placeholder: 'http://127.0.0.1:3000/mcp', oninput: (e) => { f.url = e.target.value; } })));
    rows.push(field(`Headers (Nome: valor por linha)${f.headerNames.length ? ` - atuais: ${f.headerNames.join(', ')} (vazio mantem)` : ''}`,
      el('textarea', { class: 'text-input', value: f.headersText, placeholder: 'Authorization: Bearer ...', oninput: (e) => { f.headersText = e.target.value; } })));
  } else {
    rows.push(field('Comando', el('input', { class: 'text-input', value: f.command, placeholder: 'npx', oninput: (e) => { f.command = e.target.value; } })));
    rows.push(field('Argumentos (um por linha)', el('textarea', { class: 'text-input', value: f.argsText, placeholder: '-y\n@modelcontextprotocol/server-filesystem\nC:\\temp', oninput: (e) => { f.argsText = e.target.value; } })));
    rows.push(field(`Variaveis de ambiente (KEY=valor por linha)${f.envNames.length ? ` - atuais: ${f.envNames.join(', ')} (vazio mantem)` : ''}`,
      el('textarea', { class: 'text-input', value: f.envText, placeholder: 'TOKEN=...', oninput: (e) => { f.envText = e.target.value; } })));
    rows.push(field('Diretorio de trabalho (cwd)', el('input', { class: 'text-input', value: f.cwd, placeholder: 'opcional', oninput: (e) => { f.cwd = e.target.value; } })));
  }
  const save = async () => {
    const payload = {
      id: state.editingId || undefined,
      name: f.name.trim(),
      transport: f.transport,
      enabled: f.enabled,
      timeoutMs: Number(f.timeoutMs) || 30000,
      url: f.url.trim(),
      command: f.command.trim(),
      args: f.argsText.split('\n').map((x) => x.trim()).filter(Boolean),
      cwd: f.cwd.trim(),
    };
    if (f.headersText.trim()) payload.headers = parseKeyValue(f.headersText, ':');
    if (f.envText.trim()) payload.env = parseKeyValue(f.envText, '=');
    try {
      const res = await mcpCmd('save', { server: payload });
      if (res.error) setBanner(res.error, true);
      else setBanner(res.server?.status === 'connected' ? `Servidor "${res.server.name}" conectado.` : `Servidor "${res.server.name}" salvo.`);
      state.mode = 'list';
      await load();
    } catch (e) { setBanner(String(e?.message || e), true); }
    render();
  };
  contentEl.append(
    el('div', { class: 'scripts-toolbar' },
      el('button', { class: 'btn-ghost btn-small', onclick: () => { state.mode = 'list'; render(); } }, icon('arrowLeft'), 'Voltar'),
      el('span', { class: 'flex-spacer' }),
      el('button', { class: 'btn-primary btn-small', onclick: save }, icon('save'), 'Salvar'),
    ),
    el('div', { class: 'script-card' },
      el('div', { class: 'mcp-form-grid' }, ...rows),
      el('div', { class: 'muted', text: 'Servidores MCP sao terceiros. Habilitar executa comandos/acoes externas; tools pedem confirmacao por padrao e podem ser configuradas como allow/deny na lista.' }),
    ),
  );
}

function render() {
  if (!root) return;
  bannerEl.innerHTML = '';
  if (state.capabilityNote) bannerEl.appendChild(el('div', { class: 'banner error', role: 'alert', text: state.capabilityNote }));
  if (state.banner) bannerEl.appendChild(el('div', { class: `banner${state.bannerError ? ' error' : ''}`, role: state.bannerError ? 'alert' : 'status', text: state.banner }));
  if (state.mode === 'editor') renderEditor();
  else renderList();
}

export function initMcpView() {
  root = els.mcpRoot;
  if (!root) return;
  root.innerHTML = '';
  toolbar = el('div', { class: 'scripts-toolbar' },
    el('button', { class: 'btn-primary', onclick: () => openEditor(null) }, icon('plus'), 'Novo servidor'),
    el('button', { class: 'btn-secondary', onclick: () => { refresh(); } }, icon('refresh'), 'Atualizar'),
  );
  bannerEl = el('div', {});
  contentEl = el('div', { class: 'scripts-content' });
  root.append(toolbar, bannerEl, contentEl);
  render();
  refresh();
}

export { refresh as refreshMcpView };
