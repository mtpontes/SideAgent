// Aba Scripts: lista/instalacao/editor/menus e confirmacoes de alto risco.
import { parseUserscriptMeta } from '../core/userscript-meta.js';
import { validateMatch } from '../core/userscript-match.js';
import { chooseWorld, mapRunAt } from '../core/userscript-config.js';
import { MSG } from '../shared/constants.js';
import { els, confirmDialog } from './ui.js';
import { icon } from './icons.js';

const state = {
  mode: 'list',
  scripts: [],
  available: true,
  registry: null,
  autoIntercept: true,
  banner: '',
  bannerError: false,
  selected: null,
  editSource: '',
  installSource: '',
  installUrl: null,
  menuCommands: [],
  tabId: null,
};

let root;
let toolbar;
let bannerEl;
let contentEl;
let menuEl;
let autoInterceptInput;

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
    else if (key === 'accept') node.accept = value;
    else if (key === 'rows') node.setAttribute('rows', value);
    else node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child == null) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

async function usCmd(action, payload = {}) {
  const res = await chrome.runtime.sendMessage({ type: MSG.US_CMD, action, ...payload });
  if (!res) throw new Error('Sem resposta do background');
  if (res.ok === false) throw new Error(res.error || 'Falha no comando');
  return res;
}

function setBanner(text, isError = false) {
  state.banner = text || '';
  state.bannerError = isError;
}

function parsePreview(source) {
  const parsed = parseUserscriptMeta(source);
  const matchVal = parsed.meta ? validateMatch(parsed.meta) : { valid: true, warnings: [] };
  const warnings = [...parsed.warnings, ...matchVal.warnings];
  const lines = [];
  if (parsed.errors.length) lines.push('ERROS:', ...parsed.errors.map((e) => `- ${e}`));
  if (parsed.meta) {
    const meta = parsed.meta;
    lines.push(
      `Nome: ${meta.name || '(sem nome)'}`,
      `Versao: ${meta.version || '(sem versao)'}`,
      `Namespace: ${meta.namespace || '(vazio)'}`,
      `Run-at: ${meta.runAt} (${mapRunAt(meta)})`,
      `World: ${chooseWorld(meta)}`,
      `Matches: ${meta.matches.length} | Includes: ${meta.includes.length} | Excludes: ${meta.excludes.length + meta.excludeMatches.length}`,
      `Grants: ${meta.grants.length ? meta.grants.join(', ') : '(nenhum)'}`,
      `Connect: ${meta.connects.length ? meta.connects.join(', ') : '(nenhum)'}`,
      `Requires: ${meta.requires.length} | Resources: ${Object.keys(meta.resources).length}`,
    );
  }
  if (warnings.length) lines.push('Avisos:', ...warnings.map((w) => `- ${w}`));
  return { parsed, warnings, text: lines.join('\n') || '(vazio)' };
}

function updatePreviewBox(pre, box) {
  const info = parsePreview(pre);
  box.textContent = info.text;
  box.classList.toggle('error', info.parsed.errors.length > 0);
  return info;
}

async function loadScripts() {
  const res = await usCmd('list');
  state.scripts = res.scripts || [];
  state.available = res.available !== false;
  state.registry = res.registry || null;
  state.autoIntercept = res.autoIntercept !== false;
  if (autoInterceptInput) autoInterceptInput.checked = state.autoIntercept;
}

async function loadMenuCommands() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    state.tabId = tab?.id ?? null;
    if (state.tabId == null) {
      state.menuCommands = [];
      return;
    }
    const res = await usCmd('menuCommands', { tabId: state.tabId });
    state.menuCommands = res.commands || [];
  } catch {
    state.menuCommands = [];
  }
}

function render() {
  if (!root) return;
  contentEl.innerHTML = '';
  bannerEl.innerHTML = '';
  menuEl.innerHTML = '';
  if (state.banner) {
    bannerEl.appendChild(el('div', {
      class: `banner${state.bannerError ? ' error' : ''}`,
      role: state.bannerError ? 'alert' : 'status',
      'aria-live': state.bannerError ? 'assertive' : 'polite',
      text: state.banner,
    }));
  }
  if (!state.available) {
    bannerEl.appendChild(el('div', {
      class: 'banner error',
      role: 'alert',
      text: 'chrome.userScripts indisponivel. No Chrome/Chromium 138+, abra chrome://extensions, clique em Detalhes nesta extensao e ative "Allow User Scripts"; depois recarregue a extensao.',
    }));
  } else if (state.registry && state.registry.ok === false) {
    bannerEl.appendChild(el('div', {
      class: 'banner error',
      role: 'alert',
      text: state.registry.error || 'Erro no registro de userscripts',
    }));
  }

  if (state.mode === 'list') {
    renderMenuCommands();
    renderList();
  } else if (state.mode === 'editor') {
    renderEditor();
  } else if (state.mode === 'install') {
    renderInstall();
  }
}

function renderMenuCommands() {
  if (!state.menuCommands.length) return;
  const box = el('div', { class: 'script-card' },
    el('div', { class: 'section-title', text: 'Comandos da pagina' }),
  );
  const list = el('div', { class: 'menu-list' });
  for (const cmd of state.menuCommands) {
    const row = el('div', { class: 'menu-row' },
      el('span', { text: `${cmd.scriptName || cmd.scriptId}: ${cmd.caption}` }),
      el('button', {
        class: 'btn-secondary btn-small',
        text: 'Executar',
        onclick: async () => {
          try {
            await usCmd('invokeMenuCommand', { scriptId: cmd.scriptId, tabId: cmd.tabId, id: cmd.id });
            setBanner(`Comando "${cmd.caption}" enviado.`);
            render();
          } catch (e) {
            setBanner(String(e.message || e), true);
            render();
          }
        },
      }),
    );
    list.appendChild(row);
  }
  box.appendChild(list);
  menuEl.appendChild(box);
}

function renderList() {
  if (!state.scripts.length) {
    contentEl.appendChild(el('div', { class: 'empty-state' },
      icon('download'),
      el('div', { class: 'section-title', text: 'Nenhum userscript instalado' }),
      el('div', { class: 'muted', text: 'Clique em Instalar para adicionar um script por URL, arquivo ou codigo.' }),
    ));
    return;
  }
  for (const s of state.scripts) {
    const title = s.name || '(sem nome)';
    const checkbox = el('input', {
      type: 'checkbox',
      class: 'switch-input',
      checked: s.enabled !== false,
      title: s.enabled !== false ? 'Desativar' : 'Ativar',
      'aria-label': `${s.enabled !== false ? 'Desativar' : 'Ativar'} ${title}`,
      onchange: async (e) => {
        const want = e.target.checked;
        const ok = await confirmDialog({
          title: want ? 'Ativar script' : 'Desativar script',
          message: `${want ? 'Ativar' : 'Desativar'} "${s.name || s.id}"?\n\nScripts executam codigo arbitrario nas paginas em que casam.`,
          confirmText: want ? 'Ativar' : 'Desativar',
        });
        if (!ok) { e.target.checked = !want; return; }
        try {
          await usCmd('toggle', { id: s.id, enabled: want });
          setBanner(want ? 'Script ativado.' : 'Script desativado.');
          await loadScripts();
        } catch (err) {
          setBanner(String(err.message || err), true);
        }
        render();
      },
    });
    const actions = el('div', { class: 'script-actions' },
      el('button', { class: 'btn-secondary btn-small', onclick: () => openEditor(s.id) }, icon('edit'), 'Editar'),
      el('button', {
        class: 'btn-danger-ghost btn-small',
        onclick: async () => {
          const ok = await confirmDialog({
            title: 'Remover script',
            message: `Remover "${s.name || s.id}"? Os valores GM deste script tambem serao apagados.`,
            confirmText: 'Remover',
          });
          if (!ok) return;
          try {
            await usCmd('delete', { id: s.id });
            setBanner('Script removido.');
            await loadScripts();
            await loadMenuCommands();
          } catch (err) {
            setBanner(String(err.message || err), true);
          }
          render();
        },
      }, icon('trash'), 'Remover'),
    );
    if (s.pendingUpdate) {
      actions.appendChild(el('button', {
        class: 'btn-primary btn-small',
        onclick: async () => {
          const extra = s.pendingUpdate.sourceChanged ? '\n\nA origem do update mudou em relacao a instalacao.' : '';
          const ok = await confirmDialog({
            title: 'Aplicar update',
            message: `Atualizar "${s.name}" de v${s.version || '?'} para v${s.pendingUpdate.version}?${extra}\n\nO novo codigo executara nas mesmas paginas.`,
            confirmText: 'Atualizar',
          });
          if (!ok) return;
          try {
            await usCmd('applyUpdate', { id: s.id });
            setBanner(`Atualizado para v${s.pendingUpdate.version}.`);
            await loadScripts();
            await loadMenuCommands();
          } catch (err) {
            setBanner(String(err.message || err), true);
          }
          render();
        },
      }, icon('download'), `Atualizar v${s.pendingUpdate.version}`));
    }
    const metaParts = [s.namespace || 'sem namespace'];
    if (Array.isArray(s.matches) && s.matches.length) {
      metaParts.push(`${s.matches.length} match${s.matches.length > 1 ? 'es' : ''}`);
    }
    if (s.pendingUpdate) metaParts.push(`update v${s.pendingUpdate.version} disponivel`);
    const card = el('div', { class: `script-card${s.enabled === false ? ' is-disabled' : ''}` },
      el('div', { class: 'script-card-top' },
        el('div', { class: 'script-heading' },
          el('div', { class: 'script-title-row' },
            el('div', { class: 'script-name', text: title }),
            s.version ? el('span', { class: 'badge', text: `v${s.version}` }) : null,
          ),
          el('div', { class: 'script-meta', text: metaParts.join(' · '), title: (s.matches || []).join('\n') }),
        ),
        checkbox,
      ),
      actions,
    );
    contentEl.appendChild(card);
  }
}

async function openEditor(id) {
  try {
    const res = await usCmd('get', { id });
    state.selected = res.script;
    state.editSource = res.script.code || '';
    state.mode = 'editor';
    setBanner('');
  } catch (e) {
    setBanner(String(e.message || e), true);
  }
  render();
}

function renderEditor() {
  const record = state.selected;
  if (!record) { state.mode = 'list'; renderList(); return; }
  const previewBox = el('pre', { class: 'preview-box' });
  const editor = el('textarea', {
    class: 'code-editor',
    value: state.editSource,
    'aria-label': 'Codigo do userscript',
    oninput: (e) => {
      state.editSource = e.target.value;
      updatePreviewBox(state.editSource, previewBox);
    },
  });
  updatePreviewBox(state.editSource, previewBox);
  const save = async () => {
    const info = parsePreview(state.editSource);
    if (info.parsed.errors.length) {
      setBanner('Corrija os erros de metadata antes de salvar.', true);
      render();
      return;
    }
    const ok = await confirmDialog({
      title: 'Salvar script',
      message: `Salvar alteracoes em "${record.meta?.name || record.id}"?\n\n${info.text}`,
      confirmText: 'Salvar',
    });
    if (!ok) return;
    try {
      await usCmd('save', { id: record.id, source: state.editSource });
      const res = await usCmd('get', { id: record.id });
      state.selected = res.script;
      state.editSource = res.script.code || '';
      setBanner('Script salvo.');
      await loadScripts();
    } catch (e) {
      setBanner(String(e.message || e), true);
    }
    render();
  };
  const valuesBox = el('pre', {
    class: 'preview-box',
    text: JSON.stringify(record.values || {}, null, 2),
  });
  const clearValues = el('button', {
    class: 'btn-danger-ghost btn-small',
    onclick: async () => {
      const ok = await confirmDialog({
        title: 'Limpar valores GM',
        message: `Apagar todos os valores GM de "${record.meta?.name || record.id}"?`,
        confirmText: 'Limpar',
      });
      if (!ok) return;
      try {
        await usCmd('clearValues', { id: record.id });
        state.selected = { ...record, values: {} };
        setBanner('Valores apagados.');
      } catch (e) {
        setBanner(String(e.message || e), true);
      }
      render();
    },
  }, icon('trash'), 'Limpar valores');
  contentEl.append(
    el('div', { class: 'scripts-toolbar' },
      el('button', { class: 'btn-ghost btn-small', onclick: () => { state.mode = 'list'; setBanner(''); render(); } }, icon('arrowLeft'), 'Voltar'),
      el('h2', { class: 'view-title', text: 'Editar script' }),
      el('span', { class: 'flex-spacer' }),
      el('button', { class: 'btn-primary btn-small', onclick: save }, icon('save'), 'Salvar'),
    ),
    el('div', { class: 'script-card' },
      el('div', { class: 'script-title-row' },
        el('div', { class: 'script-name', text: record.meta?.name || record.id }),
        record.meta?.version ? el('span', { class: 'badge', text: `v${record.meta.version}` }) : null,
      ),
      el('div', { class: 'muted', text: `ID: ${record.id}` }),
      el('div', { class: 'field-label', text: 'Codigo (metadata + corpo)' }),
      editor,
      el('div', { class: 'field-label', text: 'Pre-visualizacao' }),
      previewBox,
    ),
    el('div', { class: 'script-card' },
      el('div', { class: 'script-card-top' },
        el('div', { class: 'section-title', text: 'Valores GM (storage do script)' }),
        clearValues,
      ),
      valuesBox,
    ),
  );
}

function openInstall() {
  state.mode = 'install';
  state.installSource = '';
  state.installUrl = null;
  setBanner('');
  render();
}

async function loadFileIntoInstall(file) {
  if (!file) return;
  state.installSource = await file.text();
  state.installUrl = null;
  state.mode = 'install';
  setBanner(`Arquivo carregado: ${file.name}`);
  render();
}

function renderInstall() {
  const urlInput = el('input', {
    class: 'text-input',
    placeholder: 'https://.../script.user.js',
    value: state.installUrl || '',
    'aria-label': 'URL do userscript',
  });
  const previewBox = el('pre', { class: 'preview-box' });
  const editor = el('textarea', {
    class: 'code-editor',
    value: state.installSource,
    placeholder: '// ==UserScript== ... // ==/UserScript==',
    'aria-label': 'Codigo do userscript',
    oninput: (e) => {
      state.installSource = e.target.value;
      updatePreviewBox(state.installSource, previewBox);
    },
  });
  if (state.installSource) updatePreviewBox(state.installSource, previewBox);
  else previewBox.textContent = 'Informe uma URL, cole o codigo ou arraste um arquivo .user.js.';

  const download = async () => {
    const url = urlInput.value.trim();
    if (!url) return;
    setBanner('Baixando script...');
    render();
    try {
      const res = await usCmd('fetch', { url });
      state.installSource = res.source || '';
      state.installUrl = res.url || url;
      setBanner('Script baixado. Revise a pre-visualizacao e confirme a instalacao.');
    } catch (e) {
      setBanner(String(e.message || e), true);
    }
    render();
  };

  const install = async () => {
    const info = parsePreview(state.installSource);
    if (info.parsed.errors.length || !info.parsed.meta) {
      setBanner('Metadata invalida; corrija os erros antes de instalar.', true);
      render();
      return;
    }
    const ok = await confirmDialog({
      title: 'Instalar userscript',
      message: `Instalar "${info.parsed.meta.name}"?\n\n${info.text}\n\nO script executara codigo arbitrario nas paginas que casarem com os padroes.`,
      confirmText: 'Instalar',
    });
    if (!ok) return;
    setBanner('Instalando e baixando dependencias...');
    render();
    try {
      const res = await usCmd('install', { source: state.installSource, url: state.installUrl });
      setBanner(res.updated ? 'Script existente atualizado.' : 'Script instalado.');
      await loadScripts();
      await loadMenuCommands();
      state.mode = 'list';
    } catch (e) {
      setBanner(String(e.message || e), true);
    }
    render();
  };

  const fileInput = el('input', {
    type: 'file',
    accept: '.user.js,.js,text/javascript',
    'aria-label': 'Selecionar arquivo .user.js',
    onchange: (e) => loadFileIntoInstall(e.target.files?.[0]),
  });

  editor.addEventListener('dragover', (e) => e.preventDefault());
  editor.addEventListener('drop', async (e) => {
    e.preventDefault();
    await loadFileIntoInstall(e.dataTransfer?.files?.[0]);
  });

  contentEl.append(
    el('div', { class: 'scripts-toolbar' },
      el('button', { class: 'btn-ghost btn-small', onclick: () => { state.mode = 'list'; setBanner(''); render(); } }, icon('arrowLeft'), 'Voltar'),
      el('h2', { class: 'view-title', text: 'Instalar userscript' }),
      el('span', { class: 'flex-spacer' }),
      el('button', { class: 'btn-primary btn-small', onclick: install }, icon('download'), 'Instalar'),
    ),
    el('div', { class: 'script-card' },
      el('div', { class: 'field-label', text: 'Instalar por URL' }),
      el('div', { class: 'scripts-toolbar' }, urlInput, el('button', { class: 'btn-secondary btn-small', onclick: download }, icon('download'), 'Baixar')),
      el('div', { class: 'field-label', text: 'Arquivo .user.js' }),
      fileInput,
      el('div', { class: 'field-label', text: 'Ou cole o codigo' }),
      editor,
      el('div', { class: 'field-label', text: 'Pre-visualizacao' }),
      previewBox,
    ),
  );
}

export function initScriptsView() {
  root = els.scriptsRoot;
  if (!root) return;
  root.innerHTML = '';
  toolbar = el('div', { class: 'scripts-toolbar' },
    el('button', { class: 'btn-primary', onclick: openInstall }, icon('plus'), 'Instalar'),
    el('button', {
      class: 'btn-secondary',
      onclick: async () => { await refresh(); },
    }, icon('refresh'), 'Atualizar'),
    el('button', {
      class: 'btn-secondary',
      onclick: async () => {
        setBanner('Checando updates...');
        render();
        try {
          const res = await usCmd('checkAllUpdates');
          const found = (res.updates || []).filter((u) => u.available);
          const errors = (res.updates || []).filter((u) => u.error);
          setBanner(
            found.length
              ? `Updates disponiveis: ${found.map((u) => `${u.name || u.id} v${u.version}`).join(', ')}`
              : `Nenhum update disponivel.${errors.length ? ` Erros: ${errors.length}` : ''}`,
            errors.length > 0 && !found.length,
          );
          await loadScripts();
        } catch (e) {
          setBanner(String(e.message || e), true);
        }
        render();
      },
    }, icon('download'), 'Checar updates'),
  );
  autoInterceptInput = el('input', {
    type: 'checkbox',
    class: 'switch-input',
    checked: state.autoIntercept,
    'aria-label': 'Interceptar .user.js',
    onchange: async (e) => {
      const want = e.target.checked;
      try {
        const res = await usCmd('setAutoIntercept', { enabled: want });
        state.autoIntercept = res.enabled !== false;
        setBanner(state.autoIntercept ? 'Interceptacao de .user.js ativada.' : 'Interceptacao de .user.js desativada.');
      } catch (err) {
        state.autoIntercept = !want;
        e.target.checked = state.autoIntercept;
        setBanner(String(err.message || err), true);
      }
      render();
    },
  });
  toolbar.append(el('label', { class: 'muted switch-label' }, autoInterceptInput, el('span', { text: 'Interceptar .user.js' })));
  bannerEl = el('div', {});
  menuEl = el('div', {});
  contentEl = el('div', {});
  root.append(toolbar, bannerEl, menuEl, contentEl);
  render();
}

export async function refreshScriptsView() {
  try {
    await loadScripts();
    await loadMenuCommands();
  } catch (e) {
    setBanner(String(e.message || e), true);
  }
  state.mode = state.mode === 'list' ? 'list' : state.mode;
  render();
}

export async function refresh() {
  try {
    await loadScripts();
    await loadMenuCommands();
  } catch (e) {
    setBanner(String(e.message || e), true);
  }
  render();
}
