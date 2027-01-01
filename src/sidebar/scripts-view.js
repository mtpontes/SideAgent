// Aba Scripts: lista/instalacao/editor/menus e confirmacoes de alto risco.
import { parseUserscriptMeta } from '../core/userscript-meta.js';
import { BACKUP_LIMITS } from '../core/userscript-backup.js';
import { validateMatch } from '../core/userscript-match.js';
import { chooseWorld, mapRunAt } from '../core/userscript-config.js';
import { MSG } from '../shared/constants.js';
import { els, confirmDialog, diffDialog, makeCardActivatable } from './ui.js';
import { icon } from './icons.js';

const state = {
  mode: 'list',
  scripts: [],
  available: true,
  registry: null,
  banner: '',
  bannerError: false,
  selected: null,
  editSource: '',
  installSource: '',
  installUrl: null,
  menuCommands: [],
  tabId: null,
  backup: null,
  backupPolicy: 'skip',
};

let root;
let toolbar;
let bannerEl;
let contentEl;
let menuEl;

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
  } else if (state.mode === 'backup') {
    renderBackup();
  }
}

function bytesToBase64Ui(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToBytesUi(b64) {
  const bin = atob(String(b64 || ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function downloadBlob(fileName, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function pickBackupFile() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.zip,.json,.txt';
  input.style.display = 'none';
  document.body.appendChild(input);
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.remove();
    if (!file) return;
    if (file.size > BACKUP_LIMITS.MAX_BACKUP_BYTES) {
      setBanner('Backup excede o limite de 10 MB', true);
      render();
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const dataBase64 = bytesToBase64Ui(new Uint8Array(buf));
      setBanner('Lendo backup do Tampermonkey...');
      render();
      const res = await usCmd('backupPreview', { dataBase64, fileName: file.name });
      state.backup = { dataBase64, fileName: file.name, preview: res };
      state.backupPolicy = 'skip';
      state.mode = 'backup';
      setBanner('');
    } catch (e) {
      setBanner(String(e.message || e), true);
    }
    render();
  });
  input.click();
}

function renderBackup() {
  if (!state.backup) { state.mode = 'list'; renderList(); return; }
  const { fileName, preview } = state.backup;
  const scripts = preview.scripts || [];
  const skipped = preview.skipped || [];
  const counts = preview.counts || {};
  const policySelect = el('select', {
    class: 'text-input',
    'aria-label': 'Conflitos',
    onchange: (e) => { state.backupPolicy = e.target.value; },
  },
    el('option', { value: 'skip' }, 'Pular scripts ja instalados'),
    el('option', { value: 'overwrite' }, 'Sobrescrever existentes'),
    el('option', { value: 'copy' }, 'Importar como copia'),
  );
  policySelect.value = state.backupPolicy;
  const lines = [
    `Formato: ${preview.format || '?'} | Scripts: ${scripts.length} | Conflitos: ${counts.conflicts ?? 0} | Ignorados: ${skipped.length}`,
  ];
  for (const s of scripts) {
    lines.push(`- ${s.name}${s.version ? ` v${s.version}` : ''} | ${s.enabled ? 'habilitado' : 'desabilitado'} | ${s.valuesCount ?? 0} valores | ${s.conflict ? '[conflito]' : '[novo]'}`);
    for (const w of s.warnings || []) lines.push(`  aviso: ${w}`);
  }
  for (const item of skipped) lines.push(`- ignorado: ${item.name} - ${item.reason}`);
  const doImport = async () => {
    if (!scripts.length) {
      setBanner('Nenhum script valido para importar.', true);
      render();
      return;
    }
    const policyLabel = { skip: 'pular conflitos', overwrite: 'sobrescrever existentes', copy: 'importar como copia' }[state.backupPolicy];
    const ok = await confirmDialog({
      title: 'Importar backup do Tampermonkey',
      message: `Importar ${scripts.length} scripts? Politica de conflitos: ${policyLabel}. Os scripts executarao codigo arbitrario nas paginas em que casam.`,
      confirmText: 'Importar',
    });
    if (!ok) return;
    try {
      const res = await usCmd('backupImport', { dataBase64: state.backup.dataBase64, fileName, policy: state.backupPolicy });
      setBanner(`Importados: ${res.imported} novos, ${res.updated} atualizados, ${res.copied} copias, ${res.skipped?.length ?? 0} ignorados.`);
      await loadScripts();
      await loadMenuCommands();
      state.backup = null;
      state.mode = 'list';
    } catch (e) {
      setBanner(String(e.message || e), true);
    }
    render();
  };
  contentEl.append(
    el('div', { class: 'scripts-toolbar' },
      el('button', { class: 'btn-ghost btn-small', onclick: () => { state.backup = null; state.mode = 'list'; setBanner(''); render(); } }, icon('arrowLeft'), 'Voltar'),
      el('span', { class: 'flex-spacer' }),
      policySelect,
      el('button', { class: 'btn-primary btn-small', onclick: doImport }, icon('check'), 'Importar'),
    ),
    el('div', { class: 'script-card' },
      el('div', { class: 'section-title', text: `Backup: ${fileName}` }),
      el('pre', { class: 'preview-box', text: lines.join('\n') }),
    ),
  );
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
      el('div', { class: 'section-title', text: 'Nenhum userscript criado' }),
      el('div', { class: 'muted', text: 'Clique em Criar para adicionar um script por URL, arquivo ou codigo.' }),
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
      el('button', {
        class: 'btn-secondary btn-small',
        onclick: async () => {
          const ok = await confirmDialog({
            title: 'Excluir script',
            message: `Excluir "${s.name || s.id}"? Os valores GM deste script tambem serao apagados.`,
            confirmText: 'Excluir',
          });
          if (!ok) return;
          try {
            await usCmd('delete', { id: s.id });
            setBanner('Script excluido.');
            await loadScripts();
            await loadMenuCommands();
          } catch (err) {
            setBanner(String(err.message || err), true);
          }
          render();
        },
      }, icon('trash'), 'Excluir'),
    );
    if (s.pendingUpdate) {
      actions.appendChild(el('button', {
        class: 'btn-secondary btn-small',
        onclick: async () => {
          try {
            const res = await usCmd('getScriptDiff', { id: s.id });
            await diffDialog({
              title: `Diff: ${s.name || s.id}`,
              summary: `v${res.currentVersion || '?'} -> v${res.newVersion || '?'} · +${res.added} -${res.removed} linhas${res.truncated ? ' · diff truncado' : ''}`,
              diff: res.diff || '',
            });
          } catch (err) {
            setBanner(String(err.message || err), true);
          }
          render();
        },
      }, icon('eye'), 'Ver diff'));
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
    makeCardActivatable(card, () => { void openEditor(s.id); }, { label: `Editar script ${title}` });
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
      el('span', { class: 'flex-spacer' }),
      el('button', {
        class: 'btn-secondary btn-small',
        onclick: async () => {
          try {
            const res = await usCmd('exportScript', { id: record.id });
            downloadBlob(res.fileName, new Blob([res.source], { type: 'text/javascript' }));
            setBanner('Script exportado.');
          } catch (e) {
            setBanner(String(e.message || e), true);
          }
          render();
        },
      }, icon('download'), 'Exportar .user.js'),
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
      setBanner('Metadata invalida; corrija os erros antes de criar.', true);
      render();
      return;
    }
    const ok = await confirmDialog({
      title: 'Criar userscript',
      message: `Criar "${info.parsed.meta.name}"?\n\n${info.text}\n\nO script executara codigo arbitrario nas paginas que casarem com os padroes.`,
      confirmText: 'Criar',
    });
    if (!ok) return;
    setBanner('Criando e baixando dependencias...');
    render();
    try {
      const res = await usCmd('install', { source: state.installSource, url: state.installUrl });
      setBanner(res.updated ? 'Script existente atualizado.' : 'Script criado.');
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
      el('h2', { class: 'view-title', text: 'Criar userscript' }),
      el('span', { class: 'flex-spacer' }),
      el('button', { class: 'btn-primary btn-small', onclick: install }, icon('plus'), 'Criar'),
    ),
    el('div', { class: 'script-card' },
      el('div', { class: 'field-label', text: 'Criar por URL' }),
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
    el('button', { class: 'btn-primary', onclick: openInstall }, icon('plus'), 'Criar'),
    el('button', { class: 'btn-secondary', onclick: pickBackupFile }, icon('upload'), 'Importar backup'),
    el('button', {
      class: 'btn-secondary',
      onclick: async () => {
        try {
          const res = await usCmd('backupExport');
          downloadBlob(res.fileName, new Blob([base64ToBytesUi(res.base64)], { type: 'application/zip' }));
          setBanner(`Backup exportado (${res.count} scripts).`);
        } catch (e) {
          setBanner(String(e.message || e), true);
        }
        render();
      },
    }, icon('archive'), 'Exportar backup'),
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
  bannerEl = el('div', {});
  menuEl = el('div', {});
  contentEl = el('div', { class: 'scripts-content' });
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
