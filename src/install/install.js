// Pagina interna de instalacao de .user.js interceptado.
import { parseUserscriptMeta } from '../core/userscript-meta.js';
import { validateMatch } from '../core/userscript-match.js';
import { chooseWorld, mapRunAt } from '../core/userscript-config.js';
import { initTheme } from '../shared/theme.js';
import { MSG } from '../shared/constants.js';

const previewEl = document.getElementById('preview');
const statusEl = document.getElementById('status');
const installBtn = document.getElementById('install-btn');
const cancelBtn = document.getElementById('cancel-btn');
const sourceUrlEl = document.getElementById('source-url');

let source = '';
let installUrl = null;

function setStatus(text, isError = false) {
  statusEl.textContent = text || '';
  statusEl.classList.toggle('error', isError);
}

function buildPreview(text) {
  const parsed = parseUserscriptMeta(text);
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
  return { parsed, text: lines.join('\n') || '(vazio)' };
}

async function sendCmd(action, payload = {}) {
  const res = await chrome.runtime.sendMessage({ type: MSG.US_CMD, action, ...payload });
  if (!res) throw new Error('Sem resposta do background');
  if (res.ok === false) throw new Error(res.error || 'Falha');
  return res;
}

async function closeTab() {
  try {
    const tab = await chrome.tabs.getCurrent();
    if (tab?.id != null) await chrome.tabs.remove(tab.id);
    else window.close();
  } catch {
    window.close();
  }
}

async function init() {
  await initTheme().catch(() => {});
  const params = new URLSearchParams(location.search);
  installUrl = params.get('url');
  if (!installUrl) {
    sourceUrlEl.hidden = true;
    previewEl.textContent = 'URL do userscript ausente.';
    previewEl.classList.add('error');
    setStatus('Nao foi possivel identificar o arquivo .user.js.', true);
    return;
  }
  sourceUrlEl.textContent = installUrl;
  try {
    const res = await sendCmd('fetch', { url: installUrl });
    source = res.source || '';
    installUrl = res.url || installUrl;
    const info = buildPreview(source);
    previewEl.textContent = info.text;
    previewEl.classList.toggle('error', info.parsed.errors.length > 0);
    installBtn.disabled = info.parsed.errors.length > 0 || !info.parsed.meta;
    setStatus('Revise o conteudo e clique em Instalar para confirmar.');
  } catch (e) {
    previewEl.textContent = String(e?.message || e);
    previewEl.classList.add('error');
    setStatus('Falha ao baixar o userscript.', true);
  }
}

installBtn.addEventListener('click', async () => {
  installBtn.disabled = true;
  setStatus('Instalando e baixando dependencias...');
  try {
    const res = await sendCmd('install', { source, url: installUrl });
    setStatus(res.updated ? 'Script existente atualizado.' : 'Script instalado com sucesso.');
    installBtn.textContent = 'Instalado';
    previewEl.textContent = `${previewEl.textContent}\n\n${res.warnings?.length ? `Avisos:\n${res.warnings.join('\n')}` : ''}`;
    cancelBtn.textContent = 'Fechar';
  } catch (e) {
    installBtn.disabled = false;
    setStatus(String(e?.message || e), true);
  }
});

cancelBtn.addEventListener('click', closeTab);

init();
