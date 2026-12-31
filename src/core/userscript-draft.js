// Gera rascunho de userscript a partir de codigo temporario executado pelo
// agente (modulo puro, sem DOM/chrome). Usado pela oferta de "transformar em
// script permanente" apos um turno com execute_script bem-sucedido.

const NAME_MAX = 60;
const DESCRIPTION_MAX = 120;

function sanitizeInline(text) {
  return String(text ?? '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function buildMatchPattern(url) {
  try {
    const u = new URL(String(url ?? ''));
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    const path = (u.pathname && u.pathname !== '/') ? `${u.pathname}*` : '/*';
    return `${u.protocol}//${u.host}${path}`;
  } catch {
    return null;
  }
}

export function deriveScriptName(title, url) {
  let name = sanitizeInline(title);
  if (!name) {
    try {
      name = `Script em ${new URL(String(url ?? '')).hostname}`;
    } catch {
      name = 'Script da pagina';
    }
  }
  return name.length > NAME_MAX ? `${name.slice(0, NAME_MAX - 3)}...` : name;
}

export function buildUserscriptDraft({ code, url, title } = {}) {
  const trimmedCode = String(code ?? '').trim();
  if (!trimmedCode) return null;
  const match = buildMatchPattern(url);
  if (!match) return null;

  let origin = '';
  let pathname = '';
  try {
    const u = new URL(String(url));
    origin = u.origin;
    pathname = u.pathname;
  } catch {
    return null;
  }

  const name = deriveScriptName(title, url);
  let description = sanitizeInline(`Criado a partir de uma acao do agente em ${origin}${pathname}`);
  if (description.length > DESCRIPTION_MAX) description = description.slice(0, DESCRIPTION_MAX);

  const source = [
    '// ==UserScript==',
    `// @name         ${name}`,
    '// @namespace    sideagent',
    '// @version      1.0.0',
    `// @description  ${description}`,
    `// @match        ${match}`,
    '// @run-at       document-idle',
    '// @grant        none',
    '// ==/UserScript==',
    '',
    trimmedCode,
  ].join('\n') + '\n';

  return {
    name,
    namespace: 'sideagent',
    version: '1.0.0',
    description,
    match,
    code: trimmedCode,
    source,
  };
}