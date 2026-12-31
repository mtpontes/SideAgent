// Aba Skills: lista, editor, importacao (arquivo/pasta/colar/URL) e exportacao.
import { LIMITS } from '../shared/constants.js';
import {
  parseSkillSource, parseSkillPackage, formatSkillSource, exportSkillPackage,
} from '../core/skills.js';
import * as store from './skills-store.js';
import { els, confirmDialog, makeCardActivatable } from './ui.js';
import { icon } from './icons.js';
import { getCapability } from './tool-capability.js';
import { getProvider } from '../providers/index.js';

const TEMPLATE = `---
name: minha-skill
description: Descreve quando esta skill deve ser usada
version: 1.0.0
---

Instrucoes passo a passo para o agente.
`;

const state = {
  mode: 'list',
  skills: [],
  banner: '',
  bannerError: false,
  editingId: null,
  editingOrigin: 'user',
  editingSourceUrl: null,
  editSource: '',
  editFiles: {},
  capabilityNote: '',
  loading: false,
};

let root;
let toolbar;
let bannerEl;
let contentEl;
let fileInput;
let folderInput;
let urlInput;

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

function setBanner(text, isError = false) {
  state.banner = text || '';
  state.bannerError = isError;
}

function truncate(text, n = 140) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  return s.length > n ? `${s.slice(0, n - 3)}...` : s;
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
      state.capabilityNote = `Skills desativadas para ${providerId} / ${model}: tool calling nao suportado${when ? ` (testado em ${when})` : ''}. Troque de modelo ou teste novamente em Config.`;
    } else {
      state.capabilityNote = '';
    }
  } catch {
    state.capabilityNote = '';
  }
}

async function loadList() {
  state.loading = true;
  try {
    state.skills = await store.listSkills();
  } catch (e) {
    setBanner(String(e?.message || e), true);
  }
  state.loading = false;
}

async function refresh() {
  await loadCapabilityGate();
  await loadList();
  if (state.mode === 'list') render();
}

function renderBanner() {
  bannerEl.innerHTML = '';
  if (state.capabilityNote) {
    bannerEl.appendChild(el('div', { class: 'banner error', role: 'alert', text: state.capabilityNote }));
  }
  if (state.banner) {
    bannerEl.appendChild(el('div', {
      class: `banner${state.bannerError ? ' error' : ''}`,
      role: state.bannerError ? 'alert' : 'status',
      text: state.banner,
    }));
  }
}

function renderList() {
  contentEl.innerHTML = '';
  if (!state.skills.length) {
    contentEl.appendChild(el('div', { class: 'empty-state' },
      icon('book'),
      el('div', { class: 'section-title', text: 'Nenhuma skill criada' }),
      el('div', { class: 'muted', text: 'Clique em Nova skill, importe um arquivo/pasta ou cole um SKILL.md.' }),
    ));
    return;
  }
  for (const s of state.skills) {
    const checkbox = el('input', {
      type: 'checkbox',
      class: 'switch-input',
      checked: s.enabled !== false,
      title: s.enabled !== false ? 'Desativar' : 'Ativar',
      'aria-label': `${s.enabled !== false ? 'Desativar' : 'Ativar'} ${s.name}`,
      onchange: async (e) => {
        const want = e.target.checked;
        if (s.origin === 'imported') {
          const ok = await confirmDialog({
            title: want ? 'Ativar skill importada' : 'Desativar skill importada',
            message: `${want ? 'Ativar' : 'Desativar'} "${s.name}"? Skills importadas podem conter instrucoes de terceiros.`,
            confirmText: want ? 'Ativar' : 'Desativar',
          });
          if (!ok) { e.target.checked = !want; return; }
        }
        try {
          await store.setSkillEnabled(s.id, want);
          setBanner(want ? 'Skill ativada.' : 'Skill desativada.');
          await loadList();
        } catch (err) {
          e.target.checked = !want;
          setBanner(String(err?.message || err), true);
        }
        render();
      },
    });
    const metaParts = [];
    if (s.version) metaParts.push(`v${s.version}`);
    metaParts.push(s.origin || 'user');
    if (s.tags?.length) metaParts.push(s.tags.slice(0, 4).join(', '));
    if (s.size != null) metaParts.push(`${s.size} chars`);
    if (s.warnings) metaParts.push(`${s.warnings} aviso(s)`);
    const card = el('div', { class: `script-card${s.enabled === false ? ' is-disabled' : ''}` },
      el('div', { class: 'script-card-top' },
        el('div', { class: 'script-heading' },
          el('div', { class: 'script-title-row' },
            el('div', { class: 'script-name', text: s.name }),
            s.origin === 'imported' ? el('span', { class: 'badge badge-muted', text: 'importada' }) : null,
          ),
          el('div', { class: 'skill-desc', text: truncate(s.description, 180) }),
          el('div', { class: 'script-meta', text: metaParts.join(' | ') }),
        ),
        checkbox,
      ),
      el('div', { class: 'script-actions' },
        el('button', { class: 'btn-secondary btn-small', onclick: () => exportSkill(s.id) }, icon('download'), 'Exportar'),
        el('button', {
          class: 'btn-secondary btn-small',
          onclick: async () => {
            const ok = await confirmDialog({
              title: 'Excluir skill',
              message: `Excluir "${s.name}"?`,
              confirmText: 'Excluir',
            });
            if (!ok) return;
            try {
              await store.deleteSkill(s.id);
              setBanner('Skill excluida.');
              await loadList();
            } catch (err) {
              setBanner(String(err?.message || err), true);
            }
            render();
          },
        }, icon('trash'), 'Excluir'),
      ),
    );
    makeCardActivatable(card, () => { void openEditor(s.id); }, { label: `Editar skill ${s.name}` });
    contentEl.appendChild(card);
  }
}

async function openEditor(id = null) {
  setBanner('');
  if (!id) {
    state.mode = 'editor';
    state.editingId = null;
    state.editingOrigin = 'user';
    state.editingSourceUrl = null;
    state.editSource = '';
    state.editFiles = {};
    render();
    return;
  }
  try {
    const rec = await store.getSkill(id);
    if (!rec) throw new Error('Skill nao encontrada');
    state.mode = 'editor';
    state.editingId = rec.id;
    state.editingOrigin = rec.origin || 'user';
    state.editingSourceUrl = rec.sourceUrl || null;
    state.editSource = formatSkillSource(rec, rec.body || '');
    state.editFiles = { ...(rec.files || {}) };
  } catch (e) {
    setBanner(String(e?.message || e), true);
  }
  render();
}

function exportSkill(id) {
  try {
    const idx = state.skills.find((s) => s.id === id);
    store.getSkill(id).then((rec) => {
      if (!rec) throw new Error('Skill nao encontrada');
      const blob = new Blob([exportSkillPackage(rec)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${String(rec.name || 'skill').replace(/[^a-z0-9_-]+/gi, '-')}.skill.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(a.href);
      setBanner(`Skill "${rec.name}" exportada.`);
      render();
    }).catch((err) => { setBanner(String(err?.message || err), true); render(); });
  } catch (e) {
    setBanner(String(e?.message || e), true);
    render();
  }
}

function renderFilesEditor() {
  const wrap = el('div', { class: 'skill-files' });
  const entries = Object.entries(state.editFiles);
  if (!entries.length) {
    wrap.appendChild(el('div', { class: 'muted', text: 'Nenhum arquivo de referencia.' }));
  }
  for (const [path, content] of entries) {
    const pathInput = el('input', {
      class: 'text-input',
      value: path,
      placeholder: 'references/exemplo.md',
      'aria-label': 'Caminho do arquivo',
      oninput: (e) => {
        const next = e.target.value;
        if (next === path || Object.prototype.hasOwnProperty.call(state.editFiles, next)) return;
        delete state.editFiles[path];
        state.editFiles[next] = content;
      },
    });
    const area = el('textarea', {
      class: 'code-editor skill-file-editor',
      value: content,
      'aria-label': `Conteudo de ${path}`,
      oninput: (e) => { state.editFiles[path] = e.target.value; },
    });
    wrap.appendChild(el('div', { class: 'skill-file-row' },
      el('div', { class: 'skill-file-head' },
        pathInput,
        el('button', {
          class: 'btn-secondary btn-small',
          onclick: () => { delete state.editFiles[path]; render(); },
        }, 'Remover'),
      ),
      area,
    ));
  }
  wrap.appendChild(el('button', {
    class: 'btn-secondary btn-small',
    onclick: () => {
      let name = 'references/novo.md';
      let i = 2;
      while (Object.prototype.hasOwnProperty.call(state.editFiles, name)) name = `references/novo-${i++}.md`;
      state.editFiles[name] = '';
      render();
    },
  }, icon('plus'), 'Adicionar arquivo'));
  return wrap;
}

function renderEditor() {
  contentEl.innerHTML = '';
  const area = el('textarea', {
    class: 'code-editor',
    value: state.editSource,
    placeholder: TEMPLATE,
    'aria-label': 'Conteudo do SKILL.md',
    oninput: (e) => { state.editSource = e.target.value; },
  });
  const save = async () => {
    const parsed = parseSkillSource(state.editSource, { files: state.editFiles });
    if (parsed.errors.length) {
      setBanner(`Corrija os erros: ${parsed.errors.join('; ')}`, true);
      render();
      return;
    }
    if (state.editingOrigin === 'imported') {
      const ok = await confirmDialog({
        title: 'Salvar skill importada',
        message: `Salvar alteracoes em "${parsed.value.name}"? Skills importadas podem conter instrucoes de terceiros.`,
        confirmText: 'Salvar',
      });
      if (!ok) return;
    }
    try {
      await store.saveSkill(parsed.value, {
        id: state.editingId,
        origin: state.editingOrigin,
        sourceUrl: state.editingSourceUrl,
        warnings: parsed.warnings,
      });
      setBanner(state.editingId ? 'Skill salva.' : 'Skill criada.');
      state.mode = 'list';
      state.editingId = null;
      await loadList();
    } catch (e) {
      setBanner(String(e?.message || e), true);
    }
    render();
  };
  contentEl.append(
    el('div', { class: 'scripts-toolbar' },
      el('button', { class: 'btn-ghost btn-small', onclick: () => { state.mode = 'list'; setBanner(''); render(); } }, icon('arrowLeft'), 'Voltar'),
      el('span', { class: 'flex-spacer' }),
      el('button', { class: 'btn-primary btn-small', onclick: save }, icon('save'), 'Salvar'),
    ),
    el('div', { class: 'script-card' },
      el('div', { class: 'field-label', text: 'SKILL.md (frontmatter + instrucoes)' }),
      area,
      el('div', { class: 'field-label', text: 'Arquivos de referencia' }),
      renderFilesEditor(),
    ),
  );
  if (!state.editSource && !area.value) area.placeholder = TEMPLATE;
}

async function importSource(source, meta = {}) {
  const parsed = parseSkillSource(source, { files: meta.files || {} });
  if (parsed.errors.length) throw new Error(parsed.errors.join('; '));
  const value = parsed.value;
  const lines = [
    `Nome: ${value.name}`,
    `Descricao: ${value.description}`,
    `Versao: ${value.version || '(vazia)'}`,
    `Arquivos: ${Object.keys(value.files).length}`,
  ];
  if (parsed.warnings.length) lines.push('', 'Avisos:', ...parsed.warnings.map((w) => `- ${w}`));
  lines.push('', 'Importar esta skill? Ela podera orientar o agente nas tarefas.');
  const ok = await confirmDialog({
    title: meta.title || 'Importar skill',
    message: lines.join('\n'),
    confirmText: 'Importar',
  });
  if (!ok) return;
  const rec = await store.saveSkill(value, {
    origin: 'imported',
    sourceUrl: meta.sourceUrl || null,
    warnings: parsed.warnings,
  });
  setBanner(`Skill "${rec.name}" importada.`);
  state.mode = 'list';
  await loadList();
  render();
}

async function handleFile(file) {
  if (!file) return;
  try {
    const text = await file.text();
    if (text.length > LIMITS.MAX_SKILL_TOTAL_CHARS + LIMITS.MAX_SKILL_MD_CHARS) throw new Error('Arquivo muito grande');
    await importSource(text, { title: 'Importar skill', sourceUrl: null });
  } catch (e) {
    setBanner(String(e?.message || e), true);
    render();
  }
}

async function handleFolder(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  try {
    const paths = files.map((f) => String(f.webkitRelativePath || f.name).replace(/\\/g, '/'));
    let skillIdx = paths.findIndex((p) => p.toLowerCase() === 'skill.md' || p.toLowerCase().endsWith('/skill.md'));
    if (skillIdx === -1) skillIdx = paths.findIndex((p) => p.toLowerCase().endsWith('.md'));
    if (skillIdx === -1) throw new Error('Pasta sem SKILL.md');
    const skillPath = paths[skillIdx];
    const rootPrefix = skillPath.includes('/') ? skillPath.slice(0, skillPath.lastIndexOf('/') + 1) : '';
    const source = await files[skillIdx].text();
    const refs = {};
    for (let i = 0; i < files.length; i++) {
      if (i === skillIdx) continue;
      let rel = paths[i];
      if (rootPrefix && rel.startsWith(rootPrefix)) rel = rel.slice(rootPrefix.length);
      if (!rel || rel.toLowerCase() === 'skill.md') continue;
      const txt = await files[i].text();
      if (txt.length <= LIMITS.MAX_SKILL_FILE_CHARS) refs[rel] = txt;
    }
    await importSource(source, { title: 'Importar skill da pasta', files: refs });
  } catch (e) {
    setBanner(String(e?.message || e), true);
    render();
  }
}

async function importFromUrl() {
  const url = String(urlInput?.value || '').trim();
  if (!/^https?:\/\//i.test(url)) {
    setBanner('URL invalida: use http(s)://', true);
    render();
    return;
  }
  setBanner('Baixando skill...');
  render();
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (text.length > LIMITS.MAX_SKILL_TOTAL_CHARS + LIMITS.MAX_SKILL_MD_CHARS) throw new Error('Conteudo muito grande');
    if (text.trim().startsWith('{')) {
      const pkg = parseSkillPackage(text);
      if (pkg.errors.length) throw new Error(pkg.errors.join('; '));
      await importSource(formatSkillSource(pkg.value, pkg.value.body), {
        title: 'Importar skill da URL',
        files: pkg.value.files,
        sourceUrl: url,
      });
    } else {
      await importSource(text, { title: 'Importar skill da URL', sourceUrl: url });
    }
  } catch (e) {
    setBanner(String(e?.message || e), true);
    render();
  }
}

function render() {
  if (!root) return;
  renderBanner();
  if (state.mode === 'editor') renderEditor();
  else renderList();
}

export function initSkillsView() {
  root = els.skillsRoot;
  if (!root) return;
  root.innerHTML = '';
  toolbar = el('div', { class: 'scripts-toolbar' },
    el('button', { class: 'btn-primary', onclick: () => openEditor(null) }, icon('plus'), 'Nova skill'),
    el('button', { class: 'btn-secondary', onclick: () => fileInput.click() }, icon('upload'), 'Importar arquivo'),
    el('button', { class: 'btn-secondary', onclick: () => folderInput.click() }, icon('upload'), 'Importar pasta'),
    el('button', {
      class: 'btn-secondary',
      onclick: async () => {
        const allEnabled = state.skills.some((s) => s.enabled !== false);
        const want = !allEnabled;
        try {
          await store.setAllSkillsEnabled(want);
          setBanner(want ? 'Todas as skills ativadas.' : 'Todas as skills desativadas.');
          await loadList();
        } catch (e) { setBanner(String(e?.message || e), true); }
        render();
      },
    }, icon('refresh'), 'Alternar todas'),
  );
  urlInput = el('input', {
    class: 'text-input',
    placeholder: 'https://.../SKILL.md',
    'aria-label': 'URL da skill',
  });
  fileInput = el('input', {
    type: 'file',
    accept: '.md,.json,text/markdown,application/json',
    hidden: '',
    onchange: async (e) => {
      const f = e.target.files?.[0];
      e.target.value = '';
      await handleFile(f);
    },
  });
  folderInput = el('input', {
    type: 'file',
    hidden: '',
    onchange: async (e) => {
      const files = e.target.files;
      const copy = Array.from(files || []);
      e.target.value = '';
      await handleFolder(copy);
    },
  });
  folderInput.setAttribute('webkitdirectory', '');
  bannerEl = el('div', {});
  contentEl = el('div', { class: 'scripts-content' });
  root.append(toolbar, el('div', { class: 'scripts-toolbar' }, urlInput,
    el('button', { class: 'btn-secondary', onclick: importFromUrl }, icon('download'), 'Baixar')),
  bannerEl, contentEl, fileInput, folderInput);
  render();
  refresh();
}

export { refresh as refreshSkillsView };
